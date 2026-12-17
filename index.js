// dsh-session-set Host：为 Client 提供两个同源路由——已归档会话列表、会话磁盘缓存清理。
// 删除语义：仅清理会话自身的对话记录目录；工作区内产物不触碰；活会话拒删。
import { promises as fsp } from 'node:fs';
import { appendFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const PURGE_LOG = resolve(process.env.DSH_PROFILE_DIR || '.', 'session-set-purge.log');
const plog = (msg) => { try { appendFileSync(PURGE_LOG, `[${new Date().toISOString()}] ${msg}\n`); } catch { /* 日志尽力而为 */ } };
plog('host module loaded v2');

export const inject = ['workspaceController', 'sessionPersistence', 'sessionController', 'sessions'];
export const name = 'session-set';

const ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

// 单个会话的缓存目录约定：目录名为会话 ID（自带 session- 前缀），父目录为工作区编码目录，
// 再上一级为 sessions 根目录；realpath 必须与原路径一致（拒绝符号链接/junction 越界）。
function cacheDirOf(cachePath, sessionId) {
  const p = resolve(cachePath);
  const sid = String(sessionId);
  const expect = sid.startsWith('session-') ? sid : `session-${sid}`;
  // location.path 可能指向缓存文件本身，取其父目录再校验
  let dir = basename(p) === expect ? p : dirname(p);
  if (basename(dir) !== expect) throw new Error('缓存目录名与会话 ID 不符');
  if (!/^--.*--$/.test(basename(dirname(dir)))) throw new Error('缓存父目录不是工作区目录');
  if (basename(dirname(dirname(dir))) !== 'sessions') throw new Error('缓存不在 sessions 根目录下');
  return dir;
}

export function apply(ctx, config) {
  const disposers = [];
  ctx.inject(['webServer'], (webCtx) => {
    const web = webCtx.webServer;
    const sendJson = (res, code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(obj));
    };

    const archivedHandler = async (req, res) => {
        try {
          const ac = new AbortController();
          let base = null;
          for await (const frame of ctx.workspaceController.follow(ac.signal)) { base = frame; break; }
          if (!base || base.type !== 'baseline') { sendJson(res, 500, { ok: false, error: 'workspace baseline unavailable' }); return; }
          const archived = new Set(base.value.archivedSessionIds || []);
          const items = base.value.items || [];
          const wsOrder = new Map(items.map((w, i) => [w.workspaceId, i]));
          const wsOf = new Map();
          for (const w of items) for (const sid of w.sessionIds || []) wsOf.set(sid, w);
          const snaps = await ctx.sessionPersistence.list();
          const byId = new Map(snaps.map((s) => [s.header.id, s]));
          const titles = new Map();
          try {
            const lv = await ctx.sessionController.list({}, ac.signal);
            for (const it of lv.items || []) {
              const t = it.projections && it.projections.values && it.projections.values.title;
              if (typeof t === 'string' && t) titles.set(it.sessionId, t);
            }
          } catch { /* 标题尽力而为，缺失时回退 cwd 末段 */ }
          const rows = [];
          for (const sid of archived) {
            const s = byId.get(sid);
            const w = wsOf.get(sid);
            const cwd = (s && s.header && s.header.cwd) || '';
            rows.push({
              sessionId: sid,
              title: titles.get(sid) || (cwd ? cwd.split(/[\\/]/).pop() : '') || String(sid).slice(0, 8),
              createdAt: (s && s.header && s.header.createdAt) || 0,
              workspaceId: w ? w.workspaceId : '',
              workspaceTitle: w ? w.title : '',
              wsOrder: w ? (wsOrder.has(w.workspaceId) ? wsOrder.get(w.workspaceId) : 999) : 999,
            });
          }
          rows.sort((a, b) => (a.wsOrder - b.wsOrder) || (b.createdAt - a.createdAt));
          plog(`archived route rows=${rows.length}`);
          sendJson(res, 200, { ok: true, rows });
        } catch (e) {
          sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
    };

    const purgeHandler = async (req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body || '{}');
            const ids = Array.isArray(parsed.sessionIds) ? [...new Set(parsed.sessionIds.map(String))] : [];
            if (!ids.length || ids.length > 200) { sendJson(res, 400, { ok: false, error: 'sessionIds 必须是非空数组（最多 200）' }); return; }
            const results = [];
            for (const id of ids) {
              if (!ID_RE.test(id)) { results.push({ sessionId: id, ok: false, error: '会话 ID 非法' }); continue; }
              try {
                let live = false;
              try { live = !!(ctx.sessions && ctx.sessions.get(id)); } catch { live = false; }
              if (live) throw new Error('会话仍存活，拒绝删除');
                const snap = await ctx.sessionPersistence.stat(id);
                if (!snap || !snap.location || !snap.location.path) { results.push({ sessionId: id, ok: false, error: '无磁盘缓存' }); continue; }
                const dir = cacheDirOf(snap.location.path, id);
                const real = await fsp.realpath(dir);
                if (norm(real) !== norm(dir)) throw new Error('realpath 校验不通过，拒绝删除');
                await fsp.rm(dir, { recursive: true, force: true });
                plog(`purge id=${id} removed=${dir}`);
                results.push({ sessionId: id, ok: true });
              } catch (e) {
                const msg = String((e && e.message) || e);
                plog(`purge id=${id} error=${msg}`);
                results.push({ sessionId: id, ok: false, error: msg });
              }
            }
            sendJson(res, 200, { ok: results.every((r) => r.ok), results });
          } catch (e) {
            sendJson(res, 400, { ok: false, error: String((e && e.message) || e) });
          }
        });
    };
    const reg = (p, h) => {
      try { disposers.push(web.register({ kind: 'exact', path: p, auth: 'required', handler: h })); } catch { /* 路径被旧构建占据时忽略 */ }
    };
    reg('/session-set/archived-v4', archivedHandler);
    reg('/session-set/purge-v4', purgeHandler);
    reg('/session-set/archived', archivedHandler);
    reg('/session-set/purge', purgeHandler);
  });
  return () => { for (const d of disposers) { try { d(); } catch { /* 卸载期忽略 */ } } };
}