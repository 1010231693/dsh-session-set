// dsh-session-set Client：侧栏底部回收站入口 + 居中回收站面板（还原 / 彻底删除 / 搜索 / 多选 / 双语）。
window.__ModuleLoader__.load({
  id: 'dsh-session-set',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect } = React;

    const DICT = {
      zh: {
        title: '回收站', recycle: '回收站', subtitle: '已归档的会话可还原或彻底删除', search: '搜索会话名称…',
        selectAll: '全选', restore: '还原', del: '删除', cancel: '取消',
        delQ1: '彻底删除「{name}」？', delQn: '彻底删除这 {n} 个会话？',
        delWarn: '将清理会话的对话记录与磁盘缓存，不会删除它在工作区产出的文件。此操作不可恢复。',
        deleted1: '已彻底删除「{name}」', deletedN: '已彻底删除 {n} 个会话',
        restored: '已还原', failed: '操作失败：',
        empty: '回收站是空的', emptyHint: '会话被归档后会出现在这里',
        emptySearch: '没有匹配「{q}」的会话', emptyWs: '该工作区下暂无已归档会话',
        delOff: '删除能力不可用', wsAll: '全部', created: '创建于', picking: '选择工作区目录…',
      },
      en: {
        title: 'Recycle bin', recycle: 'Recycle bin', subtitle: 'Restore archived sessions or delete them permanently', search: 'Search sessions…',
        selectAll: 'Select all', restore: 'Restore', del: 'Delete', cancel: 'Cancel',
        delQ1: 'Delete “{name}” permanently?', delQn: 'Delete these {n} sessions permanently?',
        delWarn: 'This removes the conversation record and disk cache of the session. Files it created in your workspace are not touched. This cannot be undone.',
        deleted1: 'Deleted “{name}” permanently', deletedN: 'Deleted {n} sessions permanently',
        restored: 'Restored', failed: 'Failed: ',
        empty: 'Recycle bin is empty', emptyHint: 'Archived sessions will appear here',
        emptySearch: 'No sessions match “{q}”', emptyWs: 'No archived sessions in this workspace',
        delOff: 'Delete unavailable', wsAll: 'All', created: 'Created', picking: 'Choosing workspace directory…',
      },
    };
    // 工作区配色板：按工作区在注册表中的顺序取色，超出板长回退中性色。
    const PALETTE = ['#6ea8ff', '#e3b341', '#bc8cff', '#39c5cf', '#f778ba', '#ff9632', '#adbac7', '#8b949e'];

    const CSS = `
.dss-ovl{position:fixed;inset:0;z-index:9000;background:color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent);display:flex;align-items:center;justify-content:center;padding:24px}
.dss-box{width:600px;max-width:96vw;max-height:84vh;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,.45);overflow:hidden;color:var(--dsw-alias-label-primary);font-size:13px}
.dss-head{display:flex;align-items:center;gap:8px;padding:13px 14px 0}
.dss-head svg{color:var(--dsw-alias-brand-primary)}
.dss-head b{font-size:14px}
.dss-head .dss-cnt{color:var(--dsw-alias-label-secondary);font-size:12px}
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
.dss-fchip{border:1px solid var(--dsw-alias-border-l1);background:none;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:2px 10px;font-size:11px;cursor:pointer;font-family:inherit;line-height:1.6;display:inline-flex;align-items:center;gap:5px}
.dss-fchip:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.dss-fchip.on{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent)}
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
.dss-wsrow{display:flex;align-items:center;gap:8px;width:100%;padding:6px 9px;margin:2px 0;border:none;background:none;border-radius:7px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;cursor:pointer;text-align:left}
.dss-wsrow:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dss-wsrow svg{color:var(--dsw-alias-brand-primary);flex:none}
.dss-wsrow .dss-wscnt{margin-left:auto;min-width:16px;height:16px;border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);color:var(--dsw-alias-brand-primary);font-size:10px;font-weight:700;line-height:16px;text-align:center;padding:0 4px;font-variant-numeric:tabular-nums}
/* 纯图标按钮：与相邻图标按钮同尺寸（32px 热区 / 16px 字形），无底色；
   计数数字绝对定位到图标右上角、无背景 */
.dss-wsrow.dss-icononly{width:32px;height:32px;padding:0;margin:0;flex:none;display:inline-flex;align-items:center;justify-content:center;position:relative;border-radius:8px}
.dss-wsrow.dss-icononly .dss-wscnt{position:absolute;top:1px;right:1px;margin:0;padding:0;min-width:0;height:auto;line-height:1.2;background:none!important;border:none!important;font-size:10px;font-weight:700;pointer-events:none}
/* 悬停灰底与相邻三个原生图标按钮一致：取 DSH 实测灰 #2d2d2e；
   !important 用于压过按钮内联 background:transparent（内联优先级高于样式表） */
.dss-wsrow.dss-icononly:hover{background:#2d2d2e!important}
/* 键盘焦点同款灰底（与 :hover 同规则，兼作级联自检） */
.dss-wsrow.dss-icononly:focus{background:#2d2d2e!important;outline:none}
.dss-flow{display:flex;flex-direction:column;gap:4px;padding:4px 0 8px}
.dss-flow-item{display:flex;align-items:center;gap:8px;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 10px;font:inherit;font-size:12px;cursor:pointer;text-align:left}
.dss-flow-item:hover{border-color:var(--dsw-alias-brand-primary)}
.dss-flow-item svg{color:var(--dsw-alias-label-secondary);flex:none}
.dss-flow-item[disabled]{opacity:.5;cursor:default}
.dss-obtn.rst{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent)}
.dss-obtn.rst:hover{background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent)}
.dss-obtn.dlt{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent)}
.dss-obtn.dlt:hover{background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent)}
.dss-obtn:disabled{opacity:.45;cursor:not-allowed}
.dss-bulk{display:flex;align-items:center;gap:8px;padding:9px 14px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);font-size:12px;color:var(--dsw-alias-label-secondary)}
.dss-bulk .dss-sp{flex:1}
.dss-pbtn{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:7px;padding:4px 13px;font-size:12px;cursor:pointer;font-family:inherit;white-space:nowrap}
.dss-pbtn.rst{background:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);color:#08210d}
.dss-pbtn.dlt{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:#fff}
.dss-empty{padding:36px 16px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}
.dss-empty .dss-big{font-size:13px;color:var(--dsw-alias-label-primary);margin-bottom:4px}
.dss-cfovl{position:fixed;inset:0;z-index:9100;background:color-mix(in srgb, var(--dsw-alias-bg-base) 35%, transparent);display:flex;align-items:center;justify-content:center;padding:24px}
.dss-cfbox{width:320px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:14px;box-shadow:0 16px 48px rgba(0,0,0,.5)}
.dss-cft{font-size:13px;font-weight:650;color:var(--dsw-alias-state-error-primary);margin:0 0 8px}
.dss-cfw{color:var(--dsw-alias-label-secondary);font-size:12px;margin:0 0 12px;line-height:1.6}
.dss-cfrow{display:flex;gap:8px;justify-content:flex-end}
.dss-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9200;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-size:12px;padding:6px 14px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.4);max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;

    const store = {
      open: false, rows: [], delOn: true, toast: '',
      listeners: new Set(),
      set(patch) { Object.assign(this, patch); for (const fn of this.listeners) fn(); },
      sub(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
      bump() { for (const fn of this.listeners) fn(); },
    };
    // 工厂级翻译函数：apply 中赋值，按当前活动语言取词，组件直接引用（避免槽位 props.t 覆盖）
    let tFn = (k) => k;
    function useStore() {
      const [, force] = useState(0);
      useEffect(() => store.sub(() => force((x) => x + 1)), []);
      return store;
    }
    let toastTimer = null;
    function toast(msg) {
      store.set({ toast: msg });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => store.set({ toast: '' }), 2600);
    }

    const Icon = (d, size, style) => h('svg', {
      width: size || 14, height: size || 14, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      ...(style ? { style } : {}),
    }, h('path', { d }));
    const IC_TRASH = 'M2.5 4h11M6 4V2.9c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9V11M4 4l.6 8.3c0 .5.5.9 1 .9h4.8c.5 0 .9-.4 1-.9L12 4';
    const IC_SEARCH = 'M7 2.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4ZM10.2 10.2l3.3 3.3';
    const IC_X = 'm4 4 8 8M12 4l-8 8';
    const IC_RST = 'M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H6';
    const IC_DEL = 'M4.5 4.5l7 7M11.5 4.5l-7 7';

    function fmtAgo(ts, lang) {
      if (!ts) return '';
      const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
      if (m < 60) return lang === 'zh' ? `${m}分钟前` : `${m}m ago`;
      const zh = lang === 'zh';
      if (m < 1440) { const hh = Math.round(m / 60); return zh ? `${hh}小时前` : `${hh}h ago`; }
      const d = Math.round(m / 1440);
      if (d < 30) return zh ? `${d}天前` : `${d}d ago`;
      if (d < 365) { const mo = Math.round(d / 30); return zh ? `${mo}个月前` : `${mo}mo ago`; }
      const yr = Math.round(d / 365); return zh ? `${yr}年前` : `${yr}y ago`;
    }

    // 4 号图标 · 双色分层：浅蓝桶身 + 深蓝盖提手，桶身刻槽用背景色镂空
    const IconTrash4 = (size) => h('svg', {
      width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true,
    },
      h('path', { fill: '#7fb0ff', d: 'M4.2 5.4h7.6l-.65 7.6c-.05.6-.55 1.05-1.15 1.05H6.0c-.6 0-1.1-.45-1.15-1.05L4.2 5.4Z' }),
      h('rect', { x: 2.6, y: 2.7, width: 10.8, height: 2, rx: 1, fill: '#2f6fe0' }),
      h('path', { d: 'M6.2 2.7v-.8c0-.6.4-1 1-1h1.6c.6 0 1 .4 1 1v.8', fill: 'none', stroke: '#2f6fe0', strokeWidth: 1.3 }),
      h('path', { d: 'M6.6 7.6v3.8M9.4 7.6v3.8', stroke: '#101318', strokeWidth: 1.2, strokeLinecap: 'round' }),
    );

    function Entry({ count }) {
      const s = useStore();
      const n = typeof count === 'number' && count >= 0 ? count : s.rows.length;
      return h('button', {
        className: 'dss-wsrow dss-icononly', title: tFn('title'), 'aria-label': tFn('title'),
        onClick: () => { store.set({ open: true }); refetch(); probeDelete(); },
      },
        IconTrash4(16),
        n > 0
          ? h('span', {
            className: 'dss-wscnt',
            style: { color: '#8ab4ff' },
          }, n > 99 ? '99+' : String(n))
          : null,
      );
    }

    // directoryFlow 槽的接管者：回收站行 + 内建「添加工作区」目录选择流程
    let dssCtx = null;
    function DirectoryFlowRow(props) {
      const open = props && props.open;
      const busy = props && props.busy;
      const onPicked = props && props.onPicked;
      const onCancel = props && props.onCancel;
      const onError = props && props.onError;
      const s = useStore();
      // 反应式归档集合：DSH 工作区快照变化（归档/还原）立即驱动角标计数
      const useWorkspaces = props && props.useWorkspaces;
      const archivedSnap = useWorkspaces ? useWorkspaces((st) => st && st.archivedSessionIds) : null;
      const archCount = archivedSnap
        ? (Array.isArray(archivedSnap) ? archivedSnap.length : (archivedSnap && typeof archivedSnap.size === 'number' ? archivedSnap.size : -1))
        : -1;
      const prevCount = React.useRef(-1);
      React.useEffect(() => {
        if (prevCount.current >= 0 && archCount >= 0 && prevCount.current !== archCount && store.open) refetch();
        prevCount.current = archCount;
      }, [archCount]);
      const reported = React.useRef(false);
      React.useEffect(() => {
        reported.current = false;
        if (!open) return undefined;
        const finish = (fn, arg) => { if (!reported.current) { reported.current = true; fn(arg); } };
        (async () => {
          try {
            const path = await dssCtx.uiWorkspace.pickDirectory();
            if (path) finish(onPicked, path);
            else finish(onCancel);
          } catch (e) {
            finish(onError, String((e && e.message) || e));
          }
        })();
        return undefined;
      }, [open]);
      return h(React.Fragment, null,
        h('style', null, CSS),
        h(Entry, { count: archCount }),
        open ? h('div', { className: 'dss-flow' },
          h('button', { className: 'dss-flow-item', disabled: !!busy },
            h('span', null, tFn('picking'))),
        ) : null,
      );
    }

    let refetch = () => {};
    let probeDelete = () => {};

    function Panel({ ctx }) {
      const t = tFn;
      const s = useStore();
      const [q, setQ] = useState('');
      const [wf, setWf] = useState('all');
      const [sel, setSel] = useState(() => new Set());
      const [confirmIds, setConfirmIds] = useState(null);
      const [, force] = useState(0);
      useEffect(() => ctx.locale.subscribe(() => force((x) => x + 1)), [ctx]);
      useEffect(() => {
        const onKey = (e) => {
          if (e.key !== 'Escape' || !store.open) return;
          if (confirmIds) { setConfirmIds(null); return; }
          store.set({ open: false });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [confirmIds]);
      if (!s.open) return null;
      const lang = (ctx.locale.getLocale() || {}).id === 'en' ? 'en' : 'zh';
      const wsList = [];
      for (const r of s.rows) if (!wsList.includes(r.workspaceId)) wsList.push(r.workspaceId);
      const colorOf = (wsId) => PALETTE[wsList.indexOf(wsId) % PALETTE.length];
      const filtered = s.rows.filter((r) =>
        (!q || r.title.toLowerCase().includes(q.trim().toLowerCase())) &&
        (wf === 'all' || r.workspaceId === wf));
      // 共享网格列宽：按当前可见行取最大内容宽，保证五列跨行严格对齐
      const estW = (str, fs) => { let w = 0; for (const ch of String(str || '')) w += ch.charCodeAt(0) > 255 ? fs : fs * 0.62; return Math.ceil(w); };
      const chipW = Math.max(56, ...filtered.map((r) => estW(r.workspaceTitle || r.workspaceId, 10.5) + 20));
      const timeW = Math.max(44, ...filtered.map((r) => estW(fmtAgo(r.createdAt, lang), 11) + 4));
      const gridCols = `22px minmax(0,1fr) ${chipW}px ${timeW}px auto`;
      const selVisible = filtered.filter((r) => sel.has(r.sessionId));
      const allSel = filtered.length > 0 && selVisible.length === filtered.length;
      const someSel = selVisible.length > 0 && !allSel;

      const restore = async (ids) => {
        let ok = 0;
        for (const id of ids) {
          try { await ctx.uiWorkspace.unarchiveSession(id); ok++; } catch { /* 逐条报告 */ }
        }
        setSel(new Set());
        await refetch();
        toast(ok === ids.length ? t('restored') : t('failed') + `${ok}/${ids.length}`);
      };
      const purge = async (ids) => {
        setConfirmIds(null);
        try {
          let r = await fetch('/session-set/purge-v4', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionIds: ids }),
          });
          if (r.status === 404) r = await fetch('/session-set/purge', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionIds: ids }),
          });
          const j = await r.json();
          const done = j && Array.isArray(j.results) ? j.results.filter((x) => x.ok).length : 0;
          const firstErr = j && Array.isArray(j.results) ? (j.results.find((x) => !x.ok) || {}).error : '';
          await refetch();
          if (done === ids.length) {
            toast(ids.length === 1 ? t('deleted1').replace('{name}', (s.rows.find((x) => x.sessionId === ids[0]) || {}).title || '') : t('deletedN').replace('{n}', ids.length));
          } else {
            toast(t('failed') + `${done}/${ids.length} ${firstErr || ''}`);
          }
        } catch (e) {
          toast(t('failed') + String((e && e.message) || e));
        }
      };

      const emptyMsg = q.trim()
        ? t('emptySearch').replace('{q}', q.trim())
        : (wf !== 'all' ? t('emptyWs') : null);

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', {
          className: 'dss-ovl',
          onClick: (e) => { if (e.target === e.currentTarget) store.set({ open: false }); },
        },
          h('div', { className: 'dss-box', role: 'dialog', 'aria-label': t('title') },
            h('div', { className: 'dss-head' },
              IconTrash4(16), h('b', null, t('title')), h('span', { className: 'dss-cnt' }, s.rows.length),
              h('button', { className: 'dss-x', 'aria-label': t('cancel'), onClick: () => store.set({ open: false }) }, Icon(IC_X, 13)),
            ),
            h('div', { className: 'dss-sub' }, t('subtitle')),
            h('div', { className: 'dss-tools' },
              h('label', { className: 'dss-cb' },
                h('input', {
                  type: 'checkbox', checked: allSel, ref: (el) => { if (el) el.indeterminate = someSel; },
                  onChange: (e) => {
                    const next = new Set(sel);
                    if (e.target.checked) for (const r of filtered) next.add(r.sessionId);
                    else for (const r of filtered) next.delete(r.sessionId);
                    setSel(next);
                  },
                }), t('selectAll')),
              h('span', { className: 'dss-srch' },
                Icon(IC_SEARCH, 13),
                h('input', { value: q, placeholder: t('search'), onChange: (e) => setQ(e.target.value) })),
            ),
            h('div', { className: 'dss-chips' },
              h('button', { className: 'dss-fchip' + (wf === 'all' ? ' on' : ''), onClick: () => setWf('all') }, t('wsAll')),
              wsList.map((w) => {
                const title = (s.rows.find((r) => r.workspaceId === w) || {}).workspaceTitle || w;
                return h('button', { key: w, className: 'dss-fchip' + (wf === w ? ' on' : ''), onClick: () => setWf(w) },
                  h('i', { style: { background: colorOf(w) } }), title);
              }),
            ),
            h('div', { className: 'dss-list' },
              filtered.length ? filtered.map((r) => {
                const c = colorOf(r.workspaceId);
                return h('div', { key: r.sessionId, className: 'dss-row', style: { gridTemplateColumns: gridCols } },
                  h('label', { className: 'dss-cb' },
                    h('input', {
                      type: 'checkbox', checked: sel.has(r.sessionId), 'aria-label': r.title,
                      onChange: (e) => {
                        const next = new Set(sel);
                        if (e.target.checked) next.add(r.sessionId); else next.delete(r.sessionId);
                        setSel(next);
                      },
                    })),
                  h('span', { className: 'dss-nm', title: r.title }, r.title),
                  h('span', {
                    className: 'dss-chip',
                    style: { color: c, borderColor: c + '55', background: c + '26' },
                  }, r.workspaceTitle || r.workspaceId),
                  h('span', { className: 'dss-tm' }, fmtAgo(r.createdAt, lang)),
                  h('span', { className: 'dss-ops' },
                    h('button', { className: 'dss-obtn rst', onClick: () => restore([r.sessionId]) },
                      Icon(IC_RST, 11), ' ', t('restore')),
                    h('button', {
                      className: 'dss-obtn dlt', disabled: !s.delOn, title: s.delOn ? '' : t('delOff'),
                      onClick: () => setConfirmIds([r.sessionId]),
                    }, Icon(IC_DEL, 11), ' ', t('del')),
                  ),
                );
              }) : h('div', { className: 'dss-empty' },
                h('div', { className: 'dss-big' }, emptyMsg || t('empty')),
                emptyMsg ? null : h('div', null, t('emptyHint'))),
            ),
            sel.size ? h('div', { className: 'dss-bulk' },
              h('span', null, (lang === 'zh' ? `已选 ${sel.size} 项` : `${sel.size} selected`)),
              h('span', { className: 'dss-sp' }),
              h('button', { className: 'dss-pbtn rst', onClick: () => restore([...sel]) }, t('restore')),
              h('button', { className: 'dss-pbtn dlt', disabled: !s.delOn, onClick: () => setConfirmIds([...sel]) }, t('del')),
            ) : null,
          ),
        ),
        confirmIds ? h('div', { className: 'dss-cfovl' },
          h('div', { className: 'dss-cfbox', role: 'alertdialog', 'aria-label': t('del') },
            h('p', { className: 'dss-cft' }, t('del')),
            h('p', { className: 'dss-cfw' },
              (confirmIds.length === 1
                ? t('delQ1').replace('{name}', (s.rows.find((r) => r.sessionId === confirmIds[0]) || {}).title || '')
                : t('delQn').replace('{n}', confirmIds.length)),
              h('br'), t('delWarn')),
            h('div', { className: 'dss-cfrow' },
              h('button', { className: 'dss-pbtn', onClick: () => setConfirmIds(null) }, t('cancel')),
              h('button', { className: 'dss-pbtn dlt', onClick: () => purge(confirmIds) }, t('del')),
            ),
          ),
        ) : null,
        s.toast ? h('div', { className: 'dss-toast' }, s.toast) : null,
      );
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        dssCtx = ctx;
        // 样式表同时挂到 document.head，确保全局生效（不依赖槽位内挂载）
        ctx.effect(() => {
          const el = document.createElement('style');
          el.setAttribute('data-dss-style', '1');
          el.textContent = CSS;
          document.head.appendChild(el);
          return () => el.remove();
        }, 'dss-style-head');
        // 逐语言注册字典（非合并表命名空间用非类型化形式），重复注册忽略冲突
        for (const loc of ['zh', 'en']) {
          try { ctx.locale.register('sessionSet', loc, DICT[loc]); } catch { /* 已注册 */ }
        }
        // 翻译直接读字典：按当前活动语言取词，缺失回退中文键名；语言变化时触发重渲染
        tFn = (key) => {
          const active = (ctx.locale.getLocale().active || 'zh').toLowerCase();
          const dict = DICT[active] || DICT.zh;
          return (dict && dict[key]) || DICT.zh[key] || key;
        };
        try { ctx.locale.subscribe(() => store.bump()); } catch { /* 订阅失败不阻断 */ }
        refetch = async () => {
          try {
            let r = await fetch('/session-set/archived-v4', { cache: 'no-store' });
            if (r.status === 404) r = await fetch('/session-set/archived', { cache: 'no-store' });
            const j = await r.json();
            if (j && j.ok) store.set({ rows: j.rows });
          } catch { /* 面板打开时会重试 */ }
        };
        probeDelete = async () => {
          try {
            let r = await fetch('/session-set/purge-v4', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionIds: [] }),
            });
            if (r.status === 404) r = await fetch('/session-set/purge', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionIds: [] }),
            });
            store.set({ delOn: r.status !== 404 });
          } catch { store.set({ delOn: false }); }
        };
        ctx.effect(() => {
          refetch();
          probeDelete();
          const iv = setInterval(() => { refetch(); probeDelete(); }, 30000);
          return () => clearInterval(iv);
        });
        ctx.slots.inject('sidebar.workspaces.directoryFlow', () => ctx.slots.register(
          { name: 'sidebar.workspaces.directoryFlow', priority: -1 },
          DirectoryFlowRow,
        ));
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'session-set-panel' },
          () => h(Panel, { ctx }),
        ));
      },
    };
  },
});