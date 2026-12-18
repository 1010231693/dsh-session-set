// dsh-session-set Host：提供已归档会话列表与会话彻底删除两个同源路由。
// 删除会级联清理隐藏子会话，并同步移除工作区归属、归档/置顶引用、磁盘与投影缓存。
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSessionRemover, inspectBoundWorkspaceDirs } from './lib/deletion.js'

const PURGE_LOG = resolve(process.env.DSH_PROFILE_DIR || '.', 'session-set-purge.log')
function plog(msg) {
  try { appendFileSync(PURGE_LOG, `[${new Date().toISOString()}] ${msg}\n`) } catch { /* 日志尽力而为 */ }
}
plog('host module loaded v7')

// UI 文案配置表独立于客户端代码，存放在包根 strings.json；启动时读入内存供路由下发。
const STRINGS_FILE = resolve(fileURLToPath(new URL('.', import.meta.url)), 'strings.json')
const stringsState = { data: null }
readFile(STRINGS_FILE, 'utf8')
  .then((text) => { stringsState.data = JSON.parse(text); plog(`strings loaded locales=${Object.keys(stringsState.data || {}).length}`) })
  .catch((e) => { plog(`strings load failed error=${String((e && e.message) || e)}`) })

export const name = 'session-set'
export const inject = ['workspaceController', 'workspaceRegistry', 'sessionPersistence', 'sessionController', 'sessions']

// 路由版本约定：Host 重组后旧路由可能仍占位，新构建走 -v8；Client 依次探测 v8 → v7 → v6 → v5 → v4 → 无后缀。
const ROUTES = {
  archived: ['/session-set/archived-v8', '/session-set/archived'],
  purge: ['/session-set/purge-v8', '/session-set/purge'],
}

const MAX_BODY_BYTES = 64 * 1024
const MAX_BATCH = 200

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
  const remover = createSessionRemover(ctx, { log: plog })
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

    const workspaceDirsHandler = async (req, res) => {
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
      const results = []
      for (const sessionId of [...new Set(raw.map(String))]) {
        try {
          const dirs = await inspectBoundWorkspaceDirs(ctx, sessionId)
          results.push({ sessionId, ok: true, dirs })
        } catch (e) {
          results.push({ sessionId, ok: false, error: String((e && e.message) || e) })
        }
      }
      sendJson(res, 200, { ok: results.every((r) => r.ok), results })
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
      let results
      try {
        results = await remover.removeRequested(ids, { cleanWorkspace: parsed.cleanWorkspace === true })
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String((e && e.message) || e) })
        return
      }
      sendJson(res, 200, { ok: results.every((r) => r.ok), results })
    }

    webCtx.effect(() => {
      const disposers = []
      const stringsHandler = (req, res) => {
        const data = stringsState.data
        if (!data) {
          sendJson(res, 503, { ok: false, error: 'strings not ready' })
          return
        }
        sendJson(res, 200, data)
      }
      const entries = [
        ...ROUTES.archived.map((path) => [path, archivedHandler]),
        ...ROUTES.purge.map((path) => [path, purgeHandler]),
        ['/session-set/workspace-dirs-v8', workspaceDirsHandler],
        ['/session-set/strings-v1', stringsHandler],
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
