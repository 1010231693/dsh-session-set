// dsh-session-set Host：提供已归档会话列表与会话磁盘缓存清理两个同源路由。
// 删除语义：仅清理会话自身的对话记录目录，并把它移出归档集合；工作区产物不触碰；活会话拒删。
import { promises as fsp, appendFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'

const PURGE_LOG = resolve(process.env.DSH_PROFILE_DIR || '.', 'session-set-purge.log')
function plog(msg) {
  try { appendFileSync(PURGE_LOG, `[${new Date().toISOString()}] ${msg}\n`) } catch { /* 日志尽力而为 */ }
}
plog('host module loaded v3')

export const name = 'session-set'
export const inject = ['workspaceController', 'workspaceRegistry', 'sessionPersistence', 'sessionController', 'sessions']

// 平台约定：Host recompose 后旧构建的路由可能仍占据原路径，故新构建走 -v5；
// 同时保留无后缀别名；Client 依次探测 v5 → v4 → 无后缀。
const ROUTES = {
  archived: ['/session-set/archived-v5', '/session-set/archived'],
  purge: ['/session-set/purge-v5', '/session-set/purge'],
}

const ID_RE = /^[a-zA-Z0-9_-]{8,64}$/
const MAX_BODY_BYTES = 64 * 1024
const MAX_BATCH = 200
const WORKSPACE_DIR_RE = /^--.*--$/
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p)

// 会话缓存目录约定：<sessions>/<--工作区编码-->/<会话ID>/session.v4.jsonl.zstd。
// location.path 可能指向缓存文件本身，因此先定位到会话目录，再逐级校验目录名。
function cacheDirOf(locationPath, sessionId) {
  if (typeof locationPath !== 'string' || !locationPath) throw new Error('缺少缓存路径')
  const p = resolve(locationPath)
  const expect = sessionId.startsWith('session-') ? sessionId : `session-${sessionId}`
  const dir = basename(p) === expect ? p : dirname(p)
  if (basename(dir) !== expect) throw new Error('缓存目录名与会话 ID 不符')
  if (!WORKSPACE_DIR_RE.test(basename(dirname(dir)))) throw new Error('缓存父目录不是工作区目录')
  if (basename(dirname(dirname(dir))) !== 'sessions') throw new Error('缓存不在 sessions 根目录下')
  return dir
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (status, message) => {
      if (settled) return
      settled = true
      rejectBody(Object.assign(new Error(message), { status }))
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(413, '请求体过大')
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        resolveBody(text ? JSON.parse(text) : {})
      } catch {
        rejectBody(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }))
      }
    })
    req.on('error', (e) => fail(400, String((e && e.message) || e)))
  })
}

async function currentWorkspaceBaseline(ctx) {
  const ac = new AbortController()
  try {
    for await (const frame of ctx.workspaceController.follow(ac.signal)) {
      if (frame && frame.type === 'baseline') return frame.value
      break
    }
    throw new Error('workspace baseline unavailable')
  } finally {
    ac.abort()
  }
}

export function apply(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    const web = webCtx.webServer
    const sendJson = (res, code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(obj))
    }

    const archivedHandler = async (_req, res) => {
      try {
        const base = await currentWorkspaceBaseline(ctx)
        const archived = base.archivedSessionIds || []
        const items = base.items || []
        const wsOrder = new Map(items.map((w, i) => [w.workspaceId, i]))
        const wsOf = new Map()
        for (const w of items) for (const sid of w.sessionIds || []) wsOf.set(sid, w)

        const snaps = await ctx.sessionPersistence.list()
        const byId = new Map(snaps.map((s) => [s.header.id, s]))

        // 标题来自实时会话投影；取不到时退回 cwd 目录名或短 ID，缺失不影响列表。
        const titles = new Map()
        try {
          const lv = await ctx.sessionController.list({})
          for (const it of lv.items || []) {
            const t = it.projections && it.projections.values && it.projections.values.title
            if (typeof t === 'string' && t) titles.set(it.sessionId, t)
          }
        } catch { /* 标题尽力而为 */ }

        const rows = archived.map((sid) => {
          const s = byId.get(sid)
          const w = wsOf.get(sid)
          const cwd = (s && s.header && s.header.cwd) || ''
          return {
            sessionId: sid,
            title: titles.get(sid) || (cwd ? basename(cwd) : '') || String(sid).slice(0, 8),
            createdAt: (s && s.header && s.header.createdAt) || 0,
            workspaceId: w ? w.workspaceId : '',
            workspaceTitle: w ? w.title : '',
            wsOrder: w ? (wsOrder.get(w.workspaceId) ?? items.length) : items.length,
          }
        })
        rows.sort((a, b) => (a.wsOrder - b.wsOrder) || (b.createdAt - a.createdAt))
        plog(`archived route rows=${rows.length}`)
        sendJson(res, 200, { ok: true, rows })
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String((e && e.message) || e) })
      }
    }

    const purgeOne = async (id) => {
      if (!ID_RE.test(id)) return { sessionId: id, ok: false, error: '会话 ID 非法' }
      try {
        let live = false
        try { live = !!(ctx.sessions && ctx.sessions.get(id)) } catch { live = false }
        if (live) throw new Error('会话仍存活，拒绝删除')

        const snap = await ctx.sessionPersistence.stat(id)
        const locationPath = snap && snap.location && snap.location.path
        if (!locationPath) {
          // 缓存已不存在（例如旧版本只删了文件、未移出归档集合）：只清理归档引用，让条目从回收站消失。
          await ctx.workspaceRegistry.unarchiveSession(id)
          plog(`purge id=${id} removed=none (no cache); unarchived`)
          return { sessionId: id, ok: true, removed: false, note: '无磁盘缓存' }
        }
        const dir = cacheDirOf(locationPath, id)
        const real = await fsp.realpath(dir)
        if (norm(real) !== norm(dir)) throw new Error('realpath 校验不通过，拒绝删除')
        await fsp.rm(dir, { recursive: true, force: true })
        await ctx.workspaceRegistry.unarchiveSession(id)
        plog(`purge id=${id} removed=${dir}`)
        return { sessionId: id, ok: true, removed: true }
      } catch (e) {
        const msg = String((e && e.message) || e)
        plog(`purge id=${id} error=${msg}`)
        return { sessionId: id, ok: false, error: msg }
      }
    }

    const purgeHandler = async (req, res) => {
      let parsed
      try {
        parsed = await readJsonBody(req)
      } catch (e) {
        sendJson(res, (e && e.status) || 400, { ok: false, error: String((e && e.message) || e) })
        return
      }
      const raw = parsed && Array.isArray(parsed.sessionIds) ? parsed.sessionIds : null
      if (!raw || raw.length === 0 || raw.length > MAX_BATCH) {
        sendJson(res, 400, { ok: false, error: `sessionIds 必须是非空数组（最多 ${MAX_BATCH} 项）` })
        return
      }
      const ids = [...new Set(raw.map(String))]
      const results = []
      for (const id of ids) results.push(await purgeOne(id))
      sendJson(res, 200, { ok: results.every((r) => r.ok), results })
    }

    webCtx.effect(() => {
      const disposers = []
      const entries = [
        ...ROUTES.archived.map((path) => [path, archivedHandler]),
        ...ROUTES.purge.map((path) => [path, purgeHandler]),
      ]
      for (const [path, handler] of entries) {
        try {
          disposers.push(web.register({ kind: 'exact', path, auth: 'required', handler }))
        } catch (e) {
          plog(`route busy path=${path} error=${String((e && e.message) || e)}`)
        }
      }
      return () => {
        for (const d of disposers) { try { d() } catch { /* 卸载期忽略 */ } }
      }
    }, 'session-set-routes')
  })
}
