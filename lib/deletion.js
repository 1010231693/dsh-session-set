// 会话清理引擎：定位并校验单个会话的磁盘目录，级联处理隐藏子会话，
// 移除工作区归属 / 归档 / 置顶引用，清理磁盘缓存与投影缓存，并通知界面同步。
import { promises as fsp } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

export const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/
const WORKSPACE_FOLDER_RE = /^--.*--$/
const HIDDEN_CHILD_ORIGINS = new Set(['subagent', 'side'])
const normalizeCase = (p) => (process.platform === 'win32' ? p.toLowerCase() : p)

// 缓存目录约定：<data>/sessions/<--工作区编码-->/<会话ID>/session.v4.jsonl.zstd。
// location.path 既可能指向文件，也可能直接指向目录，先归一成会话目录再做层级校验。
export function locateSessionFolder(locationPath, sessionId) {
  if (typeof locationPath !== 'string' || !locationPath) throw new Error('会话缺少磁盘位置')
  const fullPath = resolve(locationPath)
  const expectedName = sessionId.startsWith('session-') ? sessionId : `session-${sessionId}`
  const folder = basename(fullPath) === expectedName ? fullPath : dirname(fullPath)
  if (basename(folder) !== expectedName) throw new Error('缓存目录名与会话 ID 不一致')
  if (!WORKSPACE_FOLDER_RE.test(basename(dirname(folder)))) throw new Error('缓存上级不是工作区分组目录')
  if (basename(dirname(dirname(folder))) !== 'sessions') throw new Error('缓存不在 sessions 根目录下')
  return folder
}

function errorText(err) {
  return String((err && err.message) || err)
}

function serviceOf(ctx, key) {
  try {
    if (typeof ctx.get === 'function') {
      const hit = ctx.get(key)
      if (hit !== undefined) return hit
    }
  } catch { /* 可选服务缺失时继续走兜底 */ }
  try { return ctx[key] } catch { return undefined }
}

// 每条会话对应的生命周期指纹，用于阻止删除后仍未落盘的投影缓存写入复活旧记录。
function lifecycleStamp(identity) {
  if (!identity || typeof identity !== 'object') return undefined
  const created = identity.createdAt
  if (!Number.isSafeInteger(created)) return undefined
  return JSON.stringify([
    identity.formatVersion ?? null,
    created,
    identity.cwd ?? null,
    identity.isSeeded === true,
  ])
}

function headerStamp(header) {
  if (!header || typeof header !== 'object') return undefined
  return lifecycleStamp({
    formatVersion: header.version,
    createdAt: header.createdAt,
    cwd: header.cwd,
    isSeeded: header.isSeeded,
  })
}

const tableGuards = new WeakMap()

function checkpointTable(cache) {
  if (!cache) return undefined
  try {
    if (typeof cache.requireTable === 'function') return cache.requireTable()
  } catch { /* 继续尝试公开字段 */ }
  try { return cache.table } catch { return undefined }
}

// 给投影缓存表的 put 套一层拦截：已标记删除的同一生命周期，其延迟写入直接忽略。
function armCheckpointBlock(cache, sessionId, header) {
  const table = checkpointTable(cache)
  if (!table || typeof table.put !== 'function' || typeof table.delete !== 'function') return null
  let blocked = tableGuards.get(table)
  if (!blocked) {
    blocked = new Map()
    tableGuards.set(table, blocked)
    const originalPut = table.put
    table.put = function guardedPut(key, value) {
      const marks = blocked.get(key)
      if (marks) {
        const incoming = lifecycleStamp(value && value.identity)
        if (marks.has('*') || (incoming !== undefined && marks.has(incoming))) return Promise.resolve()
      }
      return originalPut.call(table, key, value)
    }
  }
  const marks = new Set()
  try {
    const existing = typeof table.get === 'function' ? table.get(sessionId) : undefined
    const s = lifecycleStamp(existing && existing.identity)
    if (s) marks.add(s)
  } catch { /* 读取旧记录仅用于精确拦截 */ }
  const hs = headerStamp(header)
  if (hs) marks.add(hs)
  if (marks.size === 0) return null
  const prior = blocked.get(sessionId)
  const merged = new Set([...(prior || []), ...marks])
  blocked.set(sessionId, merged)
  return {
    commit() { /* 保留标记，继续拦截迟到写入 */ },
    rollback() {
      const current = blocked.get(sessionId)
      if (!current) return
      for (const m of marks) current.delete(m)
      if (current.size === 0) blocked.delete(sessionId)
    },
  }
}

function sessionIsLive(ctx, sessionId) {
  try { if (ctx.sessions && typeof ctx.sessions.get === 'function' && ctx.sessions.get(sessionId)) return true } catch { /* 忽略探测异常 */ }
  const agents = serviceOf(ctx, 'agents')
  try { if (agents && typeof agents.get === 'function' && agents.get(sessionId)) return true } catch { /* 忽略探测异常 */ }
  return false
}

async function readHeaderCatalog(ctx) {
  const catalog = new Map()
  const accept = (header) => {
    if (header && typeof header.id === 'string') catalog.set(header.id, header)
  }
  const stored = await ctx.sessionPersistence.list()
  for (const snap of stored || []) accept(snap && snap.header)
  try {
    const live = typeof ctx.sessions?.list === 'function' ? ctx.sessions.list() : []
    for (const session of live || []) accept(session && session.header)
  } catch { /* 实时会话只用于补全目录 */ }
  return catalog
}

function collectChildIds(rootId, catalog) {
  const byParent = new Map()
  for (const header of catalog.values()) {
    if (!header || !HIDDEN_CHILD_ORIGINS.has(header.origin) || !header.parentSession) continue
    const list = byParent.get(header.parentSession)
    if (list) list.push(header.id)
    else byParent.set(header.parentSession, [header.id])
  }
  const visited = new Set([rootId])
  const queue = [rootId]
  const children = []
  for (let i = 0; i < queue.length; i++) {
    const next = byParent.get(queue[i]) || []
    for (const childId of next) {
      if (visited.has(childId)) continue
      visited.add(childId)
      children.push(childId)
      queue.push(childId)
    }
  }
  return children
}

async function inspectTarget(ctx, sessionId, catalog) {
  if (!SESSION_ID_RE.test(sessionId)) throw new Error('会话 ID 非法')
  if (sessionIsLive(ctx, sessionId)) throw new Error('会话仍在运行，拒绝删除')
  const catalogHeader = catalog.get(sessionId)
  let stat
  try {
    stat = await ctx.sessionPersistence.stat(sessionId)
  } catch (err) {
    throw new Error(`无法读取会话位置：${errorText(err)}`)
  }
  const locationPath = stat && stat.location && stat.location.path
  let folder = null
  if (typeof locationPath === 'string' && locationPath) {
    folder = locateSessionFolder(locationPath, sessionId)
    let real
    try {
      real = await fsp.realpath(folder)
    } catch (err) {
      throw new Error(`无法解析缓存目录：${errorText(err)}`)
    }
    if (normalizeCase(real) !== normalizeCase(folder)) throw new Error('realpath 校验不通过，拒绝删除')
    const info = await fsp.lstat(folder)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('缓存路径不是普通目录，拒绝删除')
  }
  return { id: sessionId, folder, header: (stat && stat.header) || catalogHeader }
}

async function detachWorkspaceRefs(ctx, sessionId) {
  const warnings = []
  const registry = serviceOf(ctx, 'workspaceRegistry')
  if (registry && typeof registry.list === 'function') {
    for (const workspace of registry.list() || []) {
      if (!workspace || typeof workspace.detachSession !== 'function') continue
      try {
        await workspace.detachSession(sessionId)
      } catch (err) {
        warnings.push(`工作区「${workspace.title || workspace.id || '?'}」移除会话引用失败：${errorText(err)}`)
      }
    }
  }
  if (registry && typeof registry.unpinSession === 'function') {
    try { await registry.unpinSession(sessionId) } catch (err) { warnings.push(`清除置顶引用失败：${errorText(err)}`) }
  }
  if (registry && typeof registry.unarchiveSession === 'function') {
    try { await registry.unarchiveSession(sessionId) } catch (err) { warnings.push(`移出归档集合失败：${errorText(err)}`) }
  }
  return warnings
}

function dataHomeFrom(folder) {
  if (folder) return resolve(folder, '..', '..', '..')
  if (process.env.DSH_HOME) return resolve(process.env.DSH_HOME)
  return resolve(homedir(), '.dsh')
}

async function dropPerRecordFile(home, sessionId) {
  const file = join(home, 'storages', 'session_projcache', 'sessions', `${sessionId}.json`)
  try {
    const st = await fsp.lstat(file)
    if (st.isSymbolicLink() || !st.isFile()) return [`投影缓存路径不是普通文件，未清理：${file}`]
    await fsp.unlink(file)
  } catch (err) {
    if (err && err.code === 'ENOENT') return []
    return [`投影缓存文件清理失败：${errorText(err)}`]
  }
  return []
}

async function dropLegacyCheckpointFile(home, sessionId) {
  const file = join(home, 'storages', 'session_projcache.json')
  let st
  try {
    st = await fsp.lstat(file)
  } catch (err) {
    if (err && err.code === 'ENOENT') return []
    return [`旧版投影缓存检查失败：${errorText(err)}`]
  }
  if (st.isSymbolicLink() || !st.isFile()) return [`旧版投影缓存路径不是普通文件，未清理：${file}`]
  let doc
  try {
    doc = JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch (err) {
    return [`旧版投影缓存无法解析：${errorText(err)}`]
  }
  const bucket = doc && doc.tables && doc.tables.sessions
  if (!bucket || typeof bucket !== 'object' || !Object.prototype.hasOwnProperty.call(bucket, sessionId)) return []
  delete bucket[sessionId]
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await fsp.writeFile(temp, `${JSON.stringify(doc)}\n`, 'utf8')
    await fsp.rename(temp, file)
  } catch (err) {
    try { await fsp.unlink(temp) } catch { /* 临时文件清理失败不阻塞报告 */ }
    return [`旧版投影缓存写回失败：${errorText(err)}`]
  }
  return []
}

async function clearCheckpointRecord(ctx, cache, target) {
  const warnings = []
  if (cache) {
    const table = checkpointTable(cache)
    if (table && typeof table.delete === 'function') {
      try {
        await table.delete(target.id)
      } catch (err) {
        warnings.push(`投影缓存删除失败：${errorText(err)}`)
      }
    }
  }
  const home = dataHomeFrom(target.folder)
  const direct = await dropPerRecordFile(home, target.id)
  warnings.push(...direct)
  warnings.push(...await dropLegacyCheckpointFile(home, target.id))
  return warnings
}

function notifySessionGone(ctx, sessionId) {
  try {
    if (typeof ctx.emit === 'function') ctx.emit('api-session/removed', sessionId)
  } catch (err) {
    return `会话列表同步通知失败：${errorText(err)}`
  }
  return undefined
}

async function removeSingleTarget(ctx, cache, target, log) {
  const warnings = []
  let block = null
  try {
    block = armCheckpointBlock(cache, target.id, target.header)
  } catch (err) {
    warnings.push(`投影缓存写入防护不可用：${errorText(err)}`)
  }

  let removedFiles = false
  try {
    if (target.folder) {
      await fsp.rm(target.folder, { recursive: true, force: true })
      removedFiles = true
    }
  } catch (err) {
    if (block) block.rollback()
    throw new Error(`清理会话缓存目录失败：${errorText(err)}`)
  }

  warnings.push(...await detachWorkspaceRefs(ctx, target.id))
  warnings.push(...await clearCheckpointRecord(ctx, cache, target))
  if (block) block.commit()
  const notifyWarning = notifySessionGone(ctx, target.id)
  if (notifyWarning) warnings.push(notifyWarning)

  log(`purge id=${target.id} removed=${target.folder || 'none'}`)
  return { removed: removedFiles, warnings }
}

export function createSessionRemover(ctx, options = {}) {
  const log = typeof options.log === 'function' ? options.log : () => {}

  async function planGroup(rootId, catalog) {
    const order = [...collectChildIds(rootId, catalog)].reverse()
    order.push(rootId)
    const targets = []
    for (const id of order) targets.push(await inspectTarget(ctx, id, catalog))
    return targets
  }

  async function eraseGroup(targets) {
    const cache = serviceOf(ctx, 'sessionProjectionCache')
    const deleted = []
    const warnings = []
    for (const target of targets) {
      try {
        const outcome = await removeSingleTarget(ctx, cache, target, log)
        warnings.push(...outcome.warnings)
        deleted.push(target.id)
      } catch (err) {
        const done = deleted.length ? `；已删除：${deleted.join(', ')}` : ''
        throw new Error(`删除 ${target.id} 失败：${errorText(err)}${done}`)
      }
    }
    const rootTarget = targets[targets.length - 1]
    return {
      filesRemoved: rootTarget ? rootTarget.folder !== null : false,
      children: targets.slice(0, -1).map((t) => t.id),
      warnings,
    }
  }

  async function removeRequested(ids) {
    let catalog
    try {
      catalog = await readHeaderCatalog(ctx)
    } catch (err) {
      const msg = `无法读取会话目录：${errorText(err)}`
      return ids.map((sessionId) => ({ sessionId, ok: false, error: msg }))
    }
    const results = []
    const gone = new Set()
    for (const sessionId of ids) {
      if (!SESSION_ID_RE.test(sessionId)) {
        results.push({ sessionId, ok: false, error: '会话 ID 非法' })
        continue
      }
      if (gone.has(sessionId)) {
        results.push({ sessionId, ok: true, removed: false, skipped: true })
        continue
      }
      let targets = []
      try {
        targets = await planGroup(sessionId, catalog)
        const outcome = await eraseGroup(targets)
        for (const t of targets) gone.add(t.id)
        const result = {
          sessionId,
          ok: true,
          removed: outcome.filesRemoved,
          cascaded: outcome.children,
        }
        if (outcome.warnings.length > 0) result.warning = outcome.warnings.join('；')
        results.push(result)
      } catch (err) {
        const msg = errorText(err)
        log(`purge id=${sessionId} error=${msg}`)
        results.push({ sessionId, ok: false, error: msg })
      }
    }
    return results
  }

  return { removeRequested }
}
