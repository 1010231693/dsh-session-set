// dsh-session-set Client：侧栏入口按钮（带归档计数）+ 居中回收站面板（搜索、工作区筛选、还原、彻底删除、多选、双语）。
window.__ModuleLoader__.load({
  id: 'dsh-session-set',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const DICT = {
      zh: {
        title: '回收站', subtitle: '已归档的会话可还原或彻底删除', search: '搜索会话名称…',
        selectAll: '全选', restore: '还原', del: '删除', cancel: '取消',
        delQ1: '彻底删除「{name}」？', delQn: '彻底删除这 {n} 个会话？',
        delWarn: '将清理会话的对话记录与磁盘缓存，不会删除它在工作区产出的文件。此操作不可恢复。',
        deleted1: '已彻底删除「{name}」', deletedN: '已彻底删除 {n} 个会话', noCache: '已从回收站移除（无磁盘缓存）',
        deletedWithChildren: '已彻底删除「{name}」（含 {n} 个子会话）',
        deletedNWithChildren: '已彻底删除 {n} 个会话（含 {m} 个子会话）',
        restored: '已还原', failed: '操作失败：',
        empty: '回收站是空的', emptyHint: '会话被归档后会出现在这里',
        emptySearch: '没有匹配「{q}」的会话', emptyWs: '该工作区下暂无已归档会话',
        wsAll: '全部', unknownWs: '未知工作区',
        cleanWs: '同时清理会话专属目录', cleanWsHint: '仅删除 .session 标记与该会话匹配的工作区目录，不可恢复',
        cleanWsNone: '未发现匹配的会话专属目录', cleanWsDone: '已清理 {n} 个会话专属目录',
      },
      en: {
        title: 'Recycle bin', subtitle: 'Restore archived sessions or delete them permanently', search: 'Search sessions…',
        selectAll: 'Select all', restore: 'Restore', del: 'Delete', cancel: 'Cancel',
        delQ1: 'Delete “{name}” permanently?', delQn: 'Delete these {n} sessions permanently?',
        delWarn: 'This removes the conversation record and disk cache of the session. Files it created in your workspace are not touched. This cannot be undone.',
        deleted1: 'Deleted “{name}” permanently', deletedN: 'Deleted {n} sessions permanently', noCache: 'Removed from bin (no disk cache)',
        deletedWithChildren: 'Deleted “{name}” permanently (with {n} child sessions)',
        deletedNWithChildren: 'Deleted {n} sessions permanently (with {m} child sessions)',
        restored: 'Restored', failed: 'Failed: ',
        empty: 'Recycle bin is empty', emptyHint: 'Archived sessions will appear here',
        emptySearch: 'No sessions match “{q}”', emptyWs: 'No archived sessions in this workspace',
        wsAll: 'All', unknownWs: 'Unknown workspace',
        cleanWs: 'Also clean the session workspace folder', cleanWsHint: 'Only removes workspace folders whose .session marker matches this session; cannot be undone',
        cleanWsNone: 'No matching session workspace folder found', cleanWsDone: 'Cleaned {n} session workspace folders',
      },
    }
    // 工作区配色板：按工作区在注册表中的顺序取色，超出板长循环取色。
    const PALETTE = ['#6ea8ff', '#e3b341', '#bc8cff', '#39c5cf', '#f778ba', '#ff9632', '#adbac7', '#8b949e']

    // 路由版本约定：Client 先探测最新 -vN，404 时依次回落到旧版本 / 无后缀路径。
    const ROUTE_PATHS = {
      archived: ['/session-set/archived-v8', '/session-set/archived-v7', '/session-set/archived-v6', '/session-set/archived-v5', '/session-set/archived-v4', '/session-set/archived'],
      purge: ['/session-set/purge-v8', '/session-set/purge-v7', '/session-set/purge-v6', '/session-set/purge-v5', '/session-set/purge-v4', '/session-set/purge'],
      workspaceDirs: ['/session-set/workspace-dirs-v8'],
    }

    async function fetchRoute(paths, init) {
      let res = null
      for (const p of paths) {
        res = await fetch(p, init)
        if (res.status !== 404) return res
      }
      return res
    }

    async function loadArchivedRows() {
      const res = await fetchRoute(ROUTE_PATHS.archived, { cache: 'no-store' })
      let data = null
      try { data = await res.json() } catch { /* 非 JSON 响应 */ }
      if (!res.ok || !data || !data.ok || !Array.isArray(data.rows)) {
        throw new Error((data && data.error) || `HTTP ${res.status}`)
      }
      return data.rows
    }

    const CSS = `
.dss-ovl{position:fixed;inset:0;z-index:9000;background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);display:flex;align-items:center;justify-content:center;padding:24px}
.dss-box{width:600px;max-width:96vw;max-height:84vh;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,.45);overflow:hidden;color:var(--dsw-alias-label-primary);font-size:13px}
.dss-head{display:flex;align-items:center;gap:8px;padding:13px 14px 0}
.dss-head svg{color:var(--dsw-alias-brand-primary)}
.dss-head b{font-size:14px}
.dss-head .dss-cnt{color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums}
.dss-head .dss-x{margin-left:auto}
.dss-x{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:none;background:none;color:var(--dsw-alias-label-secondary);border-radius:6px;cursor:pointer;flex:none;padding:0}
.dss-x:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dss-sub{padding:3px 14px 11px;color:var(--dsw-alias-label-secondary);font-size:12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dss-tools{display:flex;gap:10px;align-items:center;padding:10px 14px}
.dss-tools .dss-srch{flex:1}
.dss-srch{display:flex;align-items:center;gap:7px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 9px;min-width:0}
.dss-srch svg{color:var(--dsw-alias-label-secondary);flex:none}
.dss-srch input{flex:1;background:none;border:none;outline:none;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;min-width:0}
.dss-srch input::placeholder{color:var(--dsw-alias-label-secondary)}
.dss-cb{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;user-select:none;flex:none}
.dss-cb input{accent-color:var(--dsw-alias-brand-primary);width:14px;height:14px;margin:0;cursor:pointer}
.dss-chips{display:flex;gap:5px;padding:0 14px 9px;flex-wrap:wrap}
.dss-fchip{border:1px solid var(--dsw-alias-border-l1);background:none;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:2px 10px;font-size:11px;cursor:pointer;font-family:inherit;line-height:1.6;display:inline-flex;align-items:center;gap:5px;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease}
.dss-fchip:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);background:color-mix(in srgb,#6ea8ff 8%,transparent)}
.dss-fchip.on{color:color-mix(in srgb,#6ea8ff 72%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,#6ea8ff 82%,transparent);background:linear-gradient(180deg,color-mix(in srgb,#6ea8ff 26%,transparent),color-mix(in srgb,#4d8af0 14%,transparent));box-shadow:inset 0 0 0 1px rgba(138,180,255,.14),0 2px 9px rgba(47,111,224,.22);font-weight:600}
.dss-fchip.on:hover{color:color-mix(in srgb,#8ab4ff 80%,var(--dsw-alias-label-primary));border-color:#8ab4ff;background:linear-gradient(180deg,color-mix(in srgb,#6ea8ff 34%,transparent),color-mix(in srgb,#4d8af0 20%,transparent));box-shadow:inset 0 0 0 1px rgba(138,180,255,.2),0 3px 12px rgba(47,111,224,.3)}
.dss-fchip.on:focus-visible{outline:2px solid color-mix(in srgb,#6ea8ff 70%,transparent);outline-offset:1px}
.dss-fchip i{width:7px;height:7px;border-radius:50%;display:inline-block;flex:none}
.dss-list{overflow:auto;padding:2px 6px 8px;min-height:130px}
/* 行用共享网格模板：复选框/名称/工作区/时间/操作 五列跨行严格对齐 */
.dss-row{display:grid;align-items:center;gap:9px;padding:7px 8px;border-radius:8px}
.dss-row:hover{background:var(--dsw-alias-bg-layer-2)}
.dss-row .dss-nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px}
.dss-row>.dss-chip{justify-self:start}
.dss-row>.dss-tm{justify-self:end}
.dss-chip{font-size:10.5px;border-radius:999px;padding:1px 8px;line-height:1.6;border:1px solid;white-space:nowrap}
.dss-tm{color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dss-ops{display:flex;gap:4px;flex:none}
.dss-obtn{display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:6px;padding:2px 9px;font-size:11px;cursor:pointer;font-family:inherit;line-height:1.6;white-space:nowrap;border:1px solid}
.dss-obtn.rst{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.dss-obtn.rst:hover{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 18%,transparent)}
.dss-obtn.dlt{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.dss-obtn.dlt:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 18%,transparent)}
.dss-bulk{display:flex;align-items:center;gap:8px;padding:9px 14px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);font-size:12px;color:var(--dsw-alias-label-secondary)}
.dss-bulk .dss-sp{flex:1}
.dss-pbtn{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:7px;padding:4px 13px;font-size:12px;cursor:pointer;font-family:inherit;white-space:nowrap}
.dss-pbtn.rst{background:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);color:#08210d}
.dss-pbtn.dlt{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:#fff}
.dss-empty{padding:36px 16px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}
.dss-empty .dss-big{font-size:13px;color:var(--dsw-alias-label-primary);margin-bottom:4px}
.dss-cfovl{position:fixed;inset:0;z-index:9100;background:color-mix(in srgb,var(--dsw-alias-bg-base) 35%,transparent);display:flex;align-items:center;justify-content:center;padding:24px}
.dss-cfbox{width:320px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:14px;box-shadow:0 16px 48px rgba(0,0,0,.5)}
.dss-cft{font-size:13px;font-weight:650;color:var(--dsw-alias-state-error-primary);margin:0 0 8px}
.dss-cfw{color:var(--dsw-alias-label-secondary);font-size:12px;margin:0 0 12px;line-height:1.6}
.dss-cfws{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 9px;margin:0 0 12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 70%,transparent)}
.dss-cfws .dss-cb{margin:0 0 4px}
.dss-cfws-note{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.5;word-break:break-all}
.dss-cfws-note.warn{color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-secondary))}
.dss-cfrow{display:flex;gap:8px;justify-content:flex-end}
/* 侧栏入口：纯图标按钮，32px 热区 / 16px 字形，与相邻原生图标同排同尺寸；计数绝对定位右上角、无背景 */
.dss-entry{width:32px;height:32px;padding:0;margin:0;flex:none;display:inline-flex;align-items:center;justify-content:center;position:relative;border:none;border-radius:8px;background:transparent;cursor:pointer;color:inherit}
.dss-entry:hover{background:#2d2d2e!important}
.dss-entry:focus{background:#2d2d2e!important;outline:none}
.dss-entry .dss-cnt{position:absolute;top:1px;right:1px;font-size:10px;font-weight:700;line-height:1.2;color:#8ab4ff;pointer-events:none;font-variant-numeric:tabular-nums}
.dss-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9200;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-size:12px;padding:6px 14px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.4);max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`

    const store = {
      open: false,
      rows: [],
      toast: '',
      listeners: new Set(),
      set(patch) { Object.assign(this, patch); for (const fn of this.listeners) fn() },
      sub(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) },
      bump() { for (const fn of this.listeners) fn() },
    }
    let tFn = (key) => key
    let toastTimer = null

    function useStore() {
      const [, force] = useState(0)
      useEffect(() => store.sub(() => force((x) => x + 1)), [])
      return store
    }
    function toast(msg) {
      store.set({ toast: msg })
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => store.set({ toast: '' }), 2600)
    }
    async function refreshRows() {
      try { store.set({ rows: await loadArchivedRows() }) } catch { /* 保留旧列表，等待下次轮询/打开 */ }
    }

    const Icon = (d, size) => h('svg', {
      width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
    }, h('path', { d }))
    const IC_SEARCH = 'M7 2.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4ZM10.2 10.2l3.3 3.3'
    const IC_X = 'm4 4 8 8M12 4l-8 8'
    const IC_RST = 'M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H6'
    const IC_DEL = 'M4.5 4.5l7 7M11.5 4.5l-7 7'

    // 4 号图标 · 双色分层：浅蓝桶身 + 深蓝盖提手，刻槽深色。
    const IconTrash4 = (size) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true },
      h('path', { fill: '#7fb0ff', d: 'M4.2 5.4h7.6l-.65 7.6c-.05.6-.55 1.05-1.15 1.05H6.0c-.6 0-1.1-.45-1.15-1.05L4.2 5.4Z' }),
      h('rect', { x: 2.6, y: 2.7, width: 10.8, height: 2, rx: 1, fill: '#2f6fe0' }),
      h('path', { d: 'M6.2 2.7v-.8c0-.6.4-1 1-1h1.6c.6 0 1 .4 1 1v.8', fill: 'none', stroke: '#2f6fe0', strokeWidth: 1.3 }),
      h('path', { d: 'M6.6 7.6v3.8M9.4 7.6v3.8', stroke: '#101318', strokeWidth: 1.2, strokeLinecap: 'round' }),
    )

    function fmtAgo(ts, lang) {
      if (!ts) return ''
      const m = Math.max(0, Math.round((Date.now() - ts) / 60000))
      const zh = lang === 'zh'
      if (m < 60) return zh ? `${m}分钟前` : `${m}m ago`
      if (m < 1440) { const hh = Math.round(m / 60); return zh ? `${hh}小时前` : `${hh}h ago` }
      const d = Math.round(m / 1440)
      if (d < 30) return zh ? `${d}天前` : `${d}d ago`
      if (d < 365) { const mo = Math.round(d / 30); return zh ? `${mo}个月前` : `${mo}mo ago` }
      const yr = Math.round(d / 365)
      return zh ? `${yr}年前` : `${yr}y ago`
    }

    function Entry({ count }) {
      const s = useStore()
      const n = count >= 0 ? count : s.rows.length
      return h('button', {
        type: 'button', className: 'dss-entry', title: tFn('title'), 'aria-label': tFn('title'),
        onClick: () => store.set({ open: true }),
      },
        IconTrash4(16),
        n > 0 ? h('span', { className: 'dss-cnt' }, n > 99 ? '99+' : String(n)) : null,
      )
    }

    // 覆盖 sidebar.workspaces.directoryFlow（priority -1 覆盖内建）：渲染回收站入口，
    // 并接管内建「添加工作区」目录选择流程（每次 open 上升沿调用一次 pickDirectory，仅上报一次结果）。
    function makeDirectoryFlow(ctx) {
      return function DirectoryFlowSlot(props) {
        const useWS = props.useWorkspaces
        const archivedCount = useWS
          ? useWS((st) => (st && Array.isArray(st.archivedSessionIds) ? st.archivedSessionIds.length : -1))
          : -1
        const armed = useRef(false)
        const alive = useRef(true)
        const latest = useRef(props)
        latest.current = props
        useEffect(() => {
          alive.current = true
          return () => { alive.current = false }
        }, [])
        const open = props.open
        useEffect(() => {
          if (!open) { armed.current = false; return }
          if (armed.current) return
          armed.current = true
          Promise.resolve().then(() => ctx.uiWorkspace.pickDirectory()).then(
            (path) => {
              if (!alive.current) return
              if (path) latest.current.onPicked(path)
              else latest.current.onCancel()
            },
            (err) => {
              if (!alive.current) return
              latest.current.onError(String((err && err.message) || err))
            },
          )
        }, [open])
        return h(Entry, { count: archivedCount })
      }
    }

    function Panel({ ctx, slotProps }) {
      const t = tFn
      const s = useStore()
      const [q, setQ] = useState('')
      const [wf, setWf] = useState('all')
      const [sel, setSel] = useState(() => new Set())
      const [confirmIds, setConfirmIds] = useState(null)
      const [cleanWs, setCleanWs] = useState(false)
      const [wsDirs, setWsDirs] = useState(null)
      const [, force] = useState(0)

      const useWS = slotProps && slotProps.useWorkspaces
      const wsItems = useWS ? useWS((st) => (st && st.items) || null) : null
      const archivedList = useWS ? useWS((st) => (st && st.archivedSessionIds) || null) : null
      const archiveKey = archivedList ? archivedList.join('|') : ''

      useEffect(() => ctx.locale.subscribe(() => force((x) => x + 1)), [ctx])

      // 确认弹窗打开时预览可连带清理的工作区会话目录（按 .session 标记匹配）。
      useEffect(() => {
        if (!confirmIds) {
          setWsDirs(null)
          setCleanWs(false)
          return undefined
        }
        let alive = true
        setWsDirs({ loading: true, map: {} })
        setCleanWs(false)
        fetchRoute(ROUTE_PATHS.workspaceDirs, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionIds: confirmIds }),
        })
          .then((r) => r.json())
          .then((j) => {
            if (!alive) return
            const map = {}
            if (j && Array.isArray(j.results)) {
              for (const item of j.results) {
                if (item.ok) map[item.sessionId] = Array.isArray(item.dirs) ? item.dirs : []
              }
            }
            setWsDirs({ loading: false, map })
          })
          .catch(() => { if (alive) setWsDirs({ loading: false, map: {} }) })
        return () => { alive = false }
      }, [confirmIds])

      // 打开面板时、以及归档集合变化时立即刷新（反应式驱动，与轮询互为兜底）。
      useEffect(() => {
        if (!s.open) return undefined
        let alive = true
        // 短延迟合并：批量还原/删除会连续触发多次归档集合变化，只在稳定后拉一次列表。
        const timer = setTimeout(() => {
          loadArchivedRows()
            .then((rows) => { if (alive) store.set({ rows }) })
            .catch(() => { /* 保留旧列表 */ })
        }, 120)
        return () => { alive = false; clearTimeout(timer) }
      }, [s.open, archiveKey])

      // 列表刷新后剔除已不存在的选中项，避免批量操作作用于幽灵选择。
      useEffect(() => {
        if (!s.open) return
        setSel((prev) => {
          if (!prev.size) return prev
          const live = new Set(s.rows.map((r) => r.sessionId))
          const next = new Set()
          for (const id of prev) if (live.has(id)) next.add(id)
          return next.size === prev.size ? prev : next
        })
      }, [s.rows, s.open])

      useEffect(() => {
        if (!s.open) return undefined
        const onKey = (e) => {
          if (e.key !== 'Escape') return
          if (confirmIds) { setConfirmIds(null); return }
          store.set({ open: false })
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [confirmIds, s.open])

      if (!s.open) return null

      const lang = (ctx.locale.getLocale() || {}).active === 'en' ? 'en' : 'zh'
      const query = q.trim().toLowerCase()
      const registryIds = Array.isArray(wsItems) ? wsItems.map((w) => w.workspaceId) : []
      const allIds = [...new Set([...registryIds, ...s.rows.map((r) => r.workspaceId).filter((id) => id && !registryIds.includes(id))])]
      const colorOf = (id) => {
        const i = allIds.indexOf(id)
        return PALETTE[(i < 0 ? 0 : i) % PALETTE.length]
      }
      const chipTitle = (id) => {
        const row = s.rows.find((r) => r.workspaceId === id)
        return (row && row.workspaceTitle) || id
      }
      const chipIds = allIds.filter((id) => s.rows.some((r) => r.workspaceId === id))
      const filtered = s.rows.filter((r) =>
        (!query || String(r.title).toLowerCase().includes(query)) &&
        (wf === 'all' || r.workspaceId === wf))

      // 共享网格列宽：按当前可见行取最大内容宽，保证五列跨行严格对齐。
      const estW = (str, fs) => {
        let w = 0
        for (const ch of String(str || '')) w += ch.charCodeAt(0) > 255 ? fs : fs * 0.62
        return Math.ceil(w)
      }
      const chipW = Math.max(56, ...filtered.map((r) => estW(r.workspaceTitle || r.workspaceId || t('unknownWs'), 10.5) + 20))
      const timeW = Math.max(44, ...filtered.map((r) => estW(fmtAgo(r.createdAt, lang), 11) + 4))
      const gridCols = `22px minmax(0,1fr) ${chipW}px ${timeW}px auto`
      const selVisible = filtered.filter((r) => sel.has(r.sessionId))
      const allSel = filtered.length > 0 && selVisible.length === filtered.length
      const someSel = selVisible.length > 0 && !allSel

      const restore = async (ids) => {
        let ok = 0
        let firstErr = ''
        for (const id of ids) {
          try { await ctx.uiWorkspace.unarchiveSession(id); ok++ }
          catch (e) { if (!firstErr) firstErr = String((e && e.message) || e) }
        }
        setSel(new Set())
        if (!useWS) await refreshRows() // 有反应式工作区钩子时由 archiveKey 刷新，避免重复请求
        toast(ok === ids.length ? t('restored') : t('failed') + `${ok}/${ids.length}${firstErr ? ' ' + firstErr : ''}`)
      }

      const purge = async (ids, cleanWorkspace = false) => {
        setConfirmIds(null)
        const names = ids.map((id) => (s.rows.find((r) => r.sessionId === id) || {}).title || '')
        try {
          const r = await fetchRoute(ROUTE_PATHS.purge, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionIds: ids, cleanWorkspace }),
          })
          let j = null
          try { j = await r.json() } catch { /* 非 JSON 响应 */ }
          const results = j && Array.isArray(j.results) ? j.results : []
          const okRes = results.filter((x) => x.ok)
          const firstErr = (results.find((x) => !x.ok) || {}).error || (j && j.error) || (r.ok ? '' : `HTTP ${r.status}`)
          setSel(new Set())
          if (!useWS) await refreshRows() // 有反应式工作区钩子时由 archiveKey 刷新，避免重复请求
          if (results.length === ids.length && okRes.length === ids.length) {
            const noCache = okRes.some((x) => x.removed === false)
            const childTotal = okRes.reduce((sum, x) => sum + (Array.isArray(x.cascaded) ? x.cascaded.length : 0), 0)
            const wsTotal = okRes.reduce((sum, x) => sum + (Array.isArray(x.workspaceDirs) ? x.workspaceDirs.length : 0), 0)
            const firstWarning = (okRes.find((x) => typeof x.warning === 'string' && x.warning) || {}).warning || ''
            let msg
            if (ids.length === 1) {
              const children = Array.isArray(okRes[0] && okRes[0].cascaded) ? okRes[0].cascaded.length : 0
              if (children > 0) msg = t('deletedWithChildren').replace('{name}', names[0]).replace('{n}', children)
              else if (noCache) msg = t('noCache')
              else msg = t('deleted1').replace('{name}', names[0])
            } else {
              msg = childTotal > 0
                ? t('deletedNWithChildren').replace('{n}', ids.length).replace('{m}', childTotal)
                : t('deletedN').replace('{n}', ids.length)
            }
            const parts = [msg]
            if (wsTotal > 0) parts.push(t('cleanWsDone').replace('{n}', wsTotal))
            if (firstWarning) parts.push(firstWarning)
            toast(parts.join(' · '))
          } else {
            toast(t('failed') + `${okRes.length}/${ids.length}${firstErr ? ' ' + firstErr : ''}`)
          }
        } catch (e) {
          toast(t('failed') + String((e && e.message) || e))
        }
      }

      const emptyMsg = query
        ? t('emptySearch').replace('{q}', q.trim())
        : (wf !== 'all' ? t('emptyWs') : null)

      return h(React.Fragment, null,
        h('div', {
          className: 'dss-ovl',
          onClick: (e) => { if (e.target === e.currentTarget) store.set({ open: false }) },
        },
          h('div', { className: 'dss-box', role: 'dialog', 'aria-modal': true, 'aria-label': t('title') },
            h('div', { className: 'dss-head' },
              IconTrash4(16), h('b', null, t('title')), h('span', { className: 'dss-cnt' }, s.rows.length),
              h('button', { type: 'button', className: 'dss-x', 'aria-label': t('cancel'), onClick: () => store.set({ open: false }) }, Icon(IC_X, 13)),
            ),
            h('div', { className: 'dss-sub' }, t('subtitle')),
            h('div', { className: 'dss-tools' },
              h('label', { className: 'dss-cb' },
                h('input', {
                  type: 'checkbox', checked: allSel, ref: (el) => { if (el) el.indeterminate = someSel },
                  onChange: (e) => {
                    const next = new Set(sel)
                    if (e.target.checked) for (const r of filtered) next.add(r.sessionId)
                    else for (const r of filtered) next.delete(r.sessionId)
                    setSel(next)
                  },
                }), t('selectAll')),
              h('span', { className: 'dss-srch' },
                Icon(IC_SEARCH, 13),
                h('input', { value: q, placeholder: t('search'), onChange: (e) => setQ(e.target.value) })),
            ),
            h('div', { className: 'dss-chips' },
              h('button', { type: 'button', className: 'dss-fchip' + (wf === 'all' ? ' on' : ''), onClick: () => setWf('all') }, t('wsAll')),
              chipIds.map((w) => h('button', {
                key: w, type: 'button', className: 'dss-fchip' + (wf === w ? ' on' : ''), onClick: () => setWf(w),
              },
                h('i', { style: { background: colorOf(w) } }), chipTitle(w)))),
            h('div', { className: 'dss-list' },
              filtered.length ? filtered.map((r) => {
                const c = colorOf(r.workspaceId)
                return h('div', { key: r.sessionId, className: 'dss-row', style: { gridTemplateColumns: gridCols } },
                  h('label', { className: 'dss-cb' },
                    h('input', {
                      type: 'checkbox', checked: sel.has(r.sessionId), 'aria-label': r.title,
                      onChange: (e) => {
                        const next = new Set(sel)
                        if (e.target.checked) next.add(r.sessionId); else next.delete(r.sessionId)
                        setSel(next)
                      },
                    })),
                  h('span', { className: 'dss-nm', title: r.title }, r.title),
                  h('span', {
                    className: 'dss-chip',
                    style: r.workspaceId
                      ? { color: c, borderColor: c + '55', background: c + '26' }
                      : { color: 'var(--dsw-alias-label-secondary)', borderColor: 'var(--dsw-alias-border-l1)' },
                  }, r.workspaceTitle || r.workspaceId || t('unknownWs')),
                  h('span', { className: 'dss-tm' }, fmtAgo(r.createdAt, lang)),
                  h('span', { className: 'dss-ops' },
                    h('button', { type: 'button', className: 'dss-obtn rst', onClick: () => restore([r.sessionId]) },
                      Icon(IC_RST, 11), ' ', t('restore')),
                    h('button', { type: 'button', className: 'dss-obtn dlt', onClick: () => setConfirmIds([r.sessionId]) },
                      Icon(IC_DEL, 11), ' ', t('del')),
                  ),
                )
              }) : h('div', { className: 'dss-empty' },
                h('div', { className: 'dss-big' }, emptyMsg || t('empty')),
                emptyMsg ? null : h('div', null, t('emptyHint'))),
            ),
            sel.size ? h('div', { className: 'dss-bulk' },
              h('span', null, lang === 'zh' ? `已选 ${sel.size} 项` : `${sel.size} selected`),
              h('span', { className: 'dss-sp' }),
              h('button', { type: 'button', className: 'dss-pbtn rst', onClick: () => restore([...sel]) }, t('restore')),
              h('button', { type: 'button', className: 'dss-pbtn dlt', onClick: () => setConfirmIds([...sel]) }, t('del')),
            ) : null,
          ),
        ),
        confirmIds ? h('div', { className: 'dss-cfovl' },
          h('div', { className: 'dss-cfbox', role: 'alertdialog', 'aria-modal': true, 'aria-label': t('del') },
            h('p', { className: 'dss-cft' }, t('del')),
            h('p', { className: 'dss-cfw' },
              (confirmIds.length === 1
                ? t('delQ1').replace('{name}', (s.rows.find((r) => r.sessionId === confirmIds[0]) || {}).title || '')
                : t('delQn').replace('{n}', confirmIds.length)),
              h('br'), t('delWarn')),
            (() => {
              const dirPaths = wsDirs && !wsDirs.loading
                ? confirmIds.flatMap((id) => (Array.isArray(wsDirs.map[id]) ? wsDirs.map[id] : []))
                : null
              return h('div', { className: 'dss-cfws' },
                dirPaths === null
                  ? null
                  : dirPaths.length > 0
                    ? [
                      h('label', { className: 'dss-cb' },
                        h('input', {
                          type: 'checkbox', checked: cleanWs,
                          onChange: (e) => setCleanWs(e.target.checked),
                        }), t('cleanWs')),
                      h('div', { className: 'dss-cfws-note warn' }, t('cleanWsHint')),
                      h('div', { className: 'dss-cfws-note' },
                        dirPaths.slice(0, 2).map((d) => d.path).join('\n') +
                        (dirPaths.length > 2 ? `\n+${dirPaths.length - 2}` : '')),
                    ]
                    : h('div', { className: 'dss-cfws-note' }, t('cleanWsNone')),
              )
            })(),
            h('div', { className: 'dss-cfrow' },
              h('button', { type: 'button', className: 'dss-pbtn', onClick: () => setConfirmIds(null) }, t('cancel')),
              h('button', { type: 'button', className: 'dss-pbtn dlt', onClick: () => purge(confirmIds, cleanWs) }, t('del')),
            ),
          ),
        ) : null,
        s.toast ? h('div', { className: 'dss-toast', role: 'status' }, s.toast) : null,
      )
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        // 全局样式挂到 document.head，随插件生命周期卸载。
        ctx.effect(() => {
          const el = document.createElement('style')
          el.setAttribute('data-dss-style', '1')
          el.textContent = CSS
          document.head.appendChild(el)
          return () => el.remove()
        }, 'session-set-style')

        // 逐语言注册字典并持有 disposer；非合并表命名空间用单语言非类型化形式。
        ctx.effect(() => {
          const disposers = []
          for (const loc of ['zh', 'en']) {
            try { disposers.push(ctx.locale.register('sessionSet', loc, DICT[loc])) } catch { /* 已注册 */ }
          }
          return () => { for (const d of disposers) { try { d() } catch { /* 忽略 */ } } }
        }, 'session-set-locale')

        tFn = (key) => {
          const active = ((ctx.locale.getLocale() || {}).active || 'zh').toLowerCase()
          const dict = DICT[active] || DICT.zh
          return dict[key] || DICT.en[key] || DICT.zh[key] || key
        }
        ctx.effect(() => ctx.locale.subscribe(() => store.bump()), 'session-set-locale-sync')

        // 初始拉取 + 30s 兜底轮询；打开面板与归档集合变化的即时刷新在 Panel 内。
        ctx.effect(() => {
          void refreshRows()
          const iv = setInterval(() => { void refreshRows() }, 30000)
          return () => clearInterval(iv)
        }, 'session-set-poll')

        ctx.slots.inject('sidebar.workspaces.directoryFlow', () => ctx.slots.register(
          { name: 'sidebar.workspaces.directoryFlow', priority: -1 },
          makeDirectoryFlow(ctx),
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-set-panel' },
          (props) => h(Panel, { ctx, slotProps: props }),
        ))
      },
    }
  },
})
