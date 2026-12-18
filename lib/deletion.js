// 会话清理引擎：定位并校验单个会话的磁盘目录，级联处理隐藏子会话，
// 移除工作区归属 / 归档 / 置顶引用，清理磁盘缓存与投影缓存，并通知界面同步。
import { promises as fsp } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'

export const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/
const WORKSPACE_FOLDER_RE = /^--.*--$/
const HIDDEN_CHILD_ORIGINS = new Set(['subagent', 'side'])
const SESSION_MARKER_NAME = '.session'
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

function getAgentService(ctx) {
  const agents = serviceOf(ctx, 'agents')
  return agents && typeof agents.get === 'function' ? agents : undefined
}

function getLiveAgent(ctx, sessionId) {
  const agents = getAgentService(ctx)
  if (!agents) return undefined
  try { return agents.get(sessionId) } catch { return undefined }
}

function getLiveSession(ctx, sessionId) {
  try {
    return ctx.sessions && typeof ctx.sessions.get === 'function' ? ctx.sessions.get(sessionId) : undefined
  } catch {
    return undefined
  }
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
  const liveSession = getLiveSession(ctx, sessionId)
  const liveAgent = getLiveAgent(ctx, sessionId)
  const header = (stat && stat.header) || catalogHeader || (liveSession && liveSession.header) || (liveAgent && liveAgent.session && liveAgent.session.header)
  return { id: sessionId, folder, header }
}

async function resolveMaterializedFolder(ctx, sessionId) {
  let stat
  try {
    stat = await ctx.sessionPersistence.stat(sessionId)
  } catch (err) {
    throw new Error(`无法读取会话位置：${errorText(err)}`)
  }
  const locationPath = stat && stat.location && stat.location.path
  if (typeof locationPath !== 'string' || !locationPath) return null
  const folder = locateSessionFolder(locationPath, sessionId)
  let real
  try {
    real = await fsp.realpath(folder)
  } catch (err) {
    throw new Error(`无法解析缓存目录：${errorText(err)}`)
  }
  if (normalizeCase(real) !== normalizeCase(folder)) throw new Error('realpath 校验不通过，拒绝删除')
  const info = await fsp.lstat(folder)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('缓存路径不是普通目录，拒绝删除')
  return folder
}

function settleBeforeDeadline(work, ms, message) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([Promise.resolve(work), timeout]).finally(() => clearTimeout(timer))
}

function collectWriteHandles(ctx, sessionId) {
  const found = new Set()
  const tracker = ctx.sessionPersistence && ctx.sessionPersistence.tracker
  if (!tracker) return []
  try {
    const direct = tracker.writers && typeof tracker.writers.get === 'function' ? tracker.writers.get(sessionId) : undefined
    if (direct) found.add(direct)
  } catch { /* 读取私有追踪器失败时继续扫句柄集合 */ }
  try {
    const handles = tracker.openHandles
    if (handles && typeof handles[Symbol.iterator] === 'function') {
      for (const handle of handles) {
        if (handle && handle.id === sessionId && handle.access === 'write') found.add(handle)
      }
    }
  } catch { /* 忽略扫描异常 */ }
  return [...found]
}

function dropAgentEntry(ctx, sessionId, agent) {
  const agents = getAgentService(ctx)
  if (!agents) return
  let entry
  try { entry = agents.store && typeof agents.store.get === 'function' ? agents.store.get(sessionId) : undefined } catch { entry = undefined }
  if (!entry) return
  try {
    if (agent && entry.agent === agent && typeof agents.detachEntered === 'function') {
      agents.detachEntered(entry)
    } else if (agents.store && typeof agents.store.delete === 'function' && (!entry.agent || entry.agent === agent)) {
      agents.store.delete(sessionId)
    } else {
      throw new Error('Agent 注册项与句柄不匹配')
    }
  } catch (err) {
    throw new Error(`无法移除 Agent 注册：${errorText(err)}`)
  }
}

async function settleLiveSession(ctx, sessionId, log) {
  const agent = getLiveAgent(ctx, sessionId)
  const session = getLiveSession(ctx, sessionId)
  if (!agent && !session) return

  const registry = serviceOf(ctx, 'workspaceRegistry')
  if (agent) {
    if (typeof agent.cancel === 'function') {
      try {
        await settleBeforeDeadline(agent.cancel({ kind: 'disposed' }), 3000, `取消会话 Agent 超时`)
      } catch (err) {
        throw new Error(`停止会话任务失败：${errorText(err)}`)
      }
    }
    try {
      if (registry && typeof registry.stopSessionActivity === 'function') {
        await settleBeforeDeadline(registry.stopSessionActivity(sessionId), 3000, `停止会话活动超时`)
      } else if (typeof ctx.parallel === 'function') {
        await settleBeforeDeadline(ctx.parallel('workspace/session-stop', { sessionId }), 3000, `停止会话活动超时`)
      }
    } catch (err) {
      throw new Error(`停止会话活动失败：${errorText(err)}`)
    }
    if (typeof agent.whenIdle === 'function') {
      try {
        await settleBeforeDeadline(agent.whenIdle(), 5000, `等待会话 Agent 空闲超时`)
      } catch (err) {
        throw new Error(`等待会话空闲失败：${errorText(err)}`)
      }
    }
    const tail = getLiveAgent(ctx, sessionId)
    if (tail && (tail.status === 'running' || tail.busy === true)) throw new Error('会话 Agent 仍在运行，未删除文件')
  }

  if (session) {
    if (typeof ctx.sessions.flush === 'function') {
      try {
        await settleBeforeDeadline(ctx.sessions.flush(session), 4000, `刷新会话缓存超时`)
      } catch (err) {
        throw new Error(`刷新会话写入失败：${errorText(err)}`)
      }
    }
    dropAgentEntry(ctx, sessionId, agent)
    const handles = collectWriteHandles(ctx, sessionId)
    let entry
    try {
      const store = ctx.sessions.store
      entry = store && typeof store.get === 'function' ? store.get(sessionId) : undefined
    } catch { entry = undefined }
    if (!entry || typeof entry.detach !== 'function') throw new Error('无法从会话存储分离会话，未删除文件')
    try {
      await settleBeforeDeadline(Promise.resolve(entry.detach()), 3000, `分离会话超时`)
    } catch (err) {
      throw new Error(`分离会话失败：${errorText(err)}`)
    }
    const allHandles = new Set([...handles, ...collectWriteHandles(ctx, sessionId)])
    for (const handle of allHandles) {
      if (typeof handle.close !== 'function') throw new Error('持久化写入句柄缺少关闭接口')
      try {
        await settleBeforeDeadline(handle.close(), 4000, `等待会话写入关闭超时`)
      } catch (err) {
        throw new Error(`关闭会话写入失败：${errorText(err)}`)
      }
    }
    const tracker = ctx.sessionPersistence && ctx.sessionPersistence.tracker
    try {
      const completion = tracker && typeof tracker.closeCompletion === 'function' ? tracker.closeCompletion(sessionId) : undefined
      if (completion) await settleBeforeDeadline(completion, 4000, `等待会话写入收尾超时`)
      const stillWriter = tracker && tracker.writers && typeof tracker.writers.get === 'function' ? tracker.writers.get(sessionId) : undefined
      if (stillWriter) throw new Error('会话写入句柄尚未释放')
    } catch (err) {
      throw new Error(`等待会话写入收尾失败：${errorText(err)}`)
    }
  } else if (agent) {
    dropAgentEntry(ctx, sessionId, agent)
  }

  if (getLiveSession(ctx, sessionId) || getLiveAgent(ctx, sessionId)) throw new Error('会话仍在内存中，未删除文件')
  log(`purge id=${sessionId} live settled`)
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

// 识别工作区里由外部约定生成的“会话专属目录”：目录下有 .session 文件，
// 且其中以 DSH_SESSION_ID= / session_id: / 裸 ID 任一形式记录了被删会话 ID。
// 没有这类目录时跳过，不做任何猜测。
function markerMatchesSessionId(content, sessionId) {
  const re = new RegExp(
    // 记录键常见写法：DSH_SESSION_ID=、session_id=/:、session= 等，也允许整行裸 ID
    `(?:^|\\n)\\s*(?:(?:[\\w-]*session[_-]?id|session)\\s*[:=]\\s*${sessionId}|${sessionId})\\s*(?:\\n|$)`,
    'i',
  )
  return re.test(content)
}

function insideRoot(rootReal, candidateReal) {
  const rel = relative(rootReal, candidateReal)
  return rel !== '' && !rel.startsWith('..') && !/^[A-Za-z]:[\\/]/.test(rel)
}

async function findBoundWorkspaceDirs(ctx, target) {
  const cwd = target.header && target.header.cwd
  if (typeof cwd !== 'string' || !cwd) return []
  let rootReal
  try {
    const st = await fsp.lstat(cwd)
    if (!st.isDirectory() || st.isSymbolicLink()) return []
    rootReal = await fsp.realpath(cwd)
  } catch { return [] }
  let entries
  try {
    entries = await fsp.readdir(rootReal, { withFileTypes: true })
  } catch { return [] }
  const matches = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    const candidate = join(rootReal, entry.name)
    const markerPath = join(candidate, SESSION_MARKER_NAME)
    let markerStat
    try {
      markerStat = await fsp.lstat(markerPath)
    } catch { continue }
    if (markerStat.isSymbolicLink() || !markerStat.isFile()) continue
    let content
    try {
      content = await fsp.readFile(markerPath, 'utf8')
    } catch { continue }
    if (!markerMatchesSessionId(content, target.id)) continue
    let candidateReal
    try {
      candidateReal = await fsp.realpath(candidate)
    } catch { continue }
    if (!insideRoot(rootReal, candidateReal)) continue
    matches.push({ path: candidate, name: entry.name })
  }
  return matches
}

async function summarizeDirTree(dir, state = { files: 0, bytes: 0, truncated: false }, depth = 0) {
  if (depth > 6 || state.files >= 2000) {
    state.truncated = true
    return state
  }
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch { return state }
  for (const entry of entries) {
    if (state.files >= 2000) {
      state.truncated = true
      return state
    }
    const child = join(dir, entry.name)
    if (entry.isSymbolicLink()) {
      state.files++
      continue
    }
    if (entry.isDirectory()) {
      state.files++
      await summarizeDirTree(child, state, depth + 1)
    } else if (entry.isFile()) {
      state.files++
      try { state.bytes += (await fsp.stat(child)).size } catch { /* 大小尽力而为 */ }
    }
  }
  return state
}

// 供确认弹窗预览：返回与该会话绑定的工作区目录清单（路径 + 条目数/字节）。
export async function inspectBoundWorkspaceDirs(ctx, sessionId) {
  if (!SESSION_ID_RE.test(sessionId)) throw new Error('会话 ID 非法')
  let header
  try {
    const stat = await ctx.sessionPersistence.stat(sessionId)
    header = stat && stat.header
  } catch { header = undefined }
  if (!header) {
    try {
      const live = getLiveSession(ctx, sessionId)
      header = live && live.header
    } catch { header = undefined }
  }
  const targets = await findBoundWorkspaceDirs(ctx, { id: sessionId, header })
  const dirs = []
  for (const found of targets) {
    const summary = await summarizeDirTree(found.path)
    dirs.push({ path: found.path, name: found.name, ...summary })
  }
  return dirs
}

async function removeBoundWorkspaceDirs(ctx, target, log) {
  const candidates = await findBoundWorkspaceDirs(ctx, target)
  const removed = []
  const warnings = []
  for (const found of candidates) {
    try {
      const summary = await summarizeDirTree(found.path)
      await fsp.rm(found.path, { recursive: true, force: true })
      removed.push({ path: found.path, name: found.name, ...summary })
      log(`workspace dir removed=${found.path}`)
    } catch (err) {
      warnings.push(`工作区会话目录清理失败（${found.path}）：${errorText(err)}`)
    }
  }
  return { removed, warnings }
}

async function removeSingleTarget(ctx, cache, target, log, workspaceCleanup) {
  const warnings = []
  let block = null
  try {
    block = armCheckpointBlock(cache, target.id, target.header)
  } catch (err) {
    warnings.push(`投影缓存写入防护不可用：${errorText(err)}`)
  }

  // 运行中的归档会话：先取消任务、等待空闲、刷新并分离会话，再定位最终落盘目录。
  let folder = target.folder
  try {
    await settleLiveSession(ctx, target.id, log)
    const refreshed = await resolveMaterializedFolder(ctx, target.id)
    if (refreshed) folder = refreshed
  } catch (err) {
    if (block) block.rollback()
    throw err
  }
  target.folder = folder

  let removedFiles = false
  try {
    if (folder) {
      await fsp.rm(folder, { recursive: true, force: true })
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

  let workspaceDirs = []
  if (workspaceCleanup) {
    const ws = await removeBoundWorkspaceDirs(ctx, target, log)
    warnings.push(...ws.warnings)
    workspaceDirs = ws.removed
  }

  log(`purge id=${target.id} removed=${folder || 'none'}`)
  return { removed: removedFiles, warnings, workspaceDirs }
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

  async function eraseGroup(targets, workspaceCleanup) {
    const cache = serviceOf(ctx, 'sessionProjectionCache')
    const deleted = []
    const warnings = []
    let workspaceDirs = []
    for (const target of targets) {
      try {
        const outcome = await removeSingleTarget(ctx, cache, target, log, workspaceCleanup)
        warnings.push(...outcome.warnings)
        workspaceDirs.push(...(outcome.workspaceDirs || []))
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
      workspaceDirs,
      warnings,
    }
  }

  async function removeRequested(ids, options = {}) {
    const workspaceCleanup = options.cleanWorkspace === true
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
        const outcome = await eraseGroup(targets, workspaceCleanup)
        for (const t of targets) gone.add(t.id)
        const result = {
          sessionId,
          ok: true,
          removed: outcome.filesRemoved,
          cascaded: outcome.children,
          workspaceDirs: outcome.workspaceDirs,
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
