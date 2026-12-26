/** Client 半：项目管家 · 商家后台风格（参考淘宝商家后台）+ 真实货架视觉。
 *  仅 require('react')。容器继承宿主 --dsw-alias-* 令牌；店铺品牌色用固定橙（ artwork 自有色）。
 *  conversation.view 货架页签 + conversation.input.dock 常驻迷你条。 */
window.__ModuleLoader__.load({
  id: '@chendb888/dsh-project-steward',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useCallback } = React
    const h = React.createElement

    const BRAND = '#ff5000'           // 淘宝橙
    const BRAND_SOFT = 'rgba(255,80,0,.1)'
    const WOOD = '#c9a06a'            // 货架木板
    const WOOD_DARK = '#a97e44'
    const C = {
      listed: '#22a06b', reviewing: '#f5a623', submitted: '#f5a623',
      draft: '#8c8c8c', rejected: '#e5484d', delisted: '#b0b0b0',
    }
    const TYPE_META = {
      'dsh-plugin': { icon: '🧩', label: '插件区', color: '#5b6cff' },
      game: { icon: '🎮', label: '游戏区', color: '#22a06b' },
      'web-app': { icon: '🖥️', label: '应用区', color: '#0ea5e9' },
      'business-system': { icon: '🏢', label: '应用区', color: '#0ea5e9' },
      engine: { icon: '⚙️', label: '引擎工具区', color: '#a855f7' },
      research: { icon: '🔬', label: '引擎工具区', color: '#a855f7' },
      host: { icon: '🏠', label: '宿主专区', color: '#8c8c8c' },
    }
    const STATUS_LABEL = { listed: '出售中', reviewing: '审核中', submitted: '审核中', draft: '待上架', rejected: '审核拒绝', delisted: '已下架' }
    const fmt = n => n == null ? '0' : (n >= 10000 ? (n / 10000).toFixed(1) + 'w' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n))
    const count = n => (n == null || Number.isNaN(Number(n))) ? '0' : Number(n).toLocaleString('zh-CN')
    const money = n => '¥' + (n == null ? '0' : Number(n).toLocaleString())
    const bg = 'var(--dsw-alias-bg-base)', layer = 'var(--dsw-alias-bg-layer-1)', layer2 = 'var(--dsw-alias-bg-layer-2)'
    const border = 'var(--dsw-alias-border-l1)', text = 'var(--dsw-alias-label-primary)', sub = 'var(--dsw-alias-label-secondary)'

    const T = {
      app: { display: 'flex', height: '100%', background: bg, color: text, fontSize: '13px', fontFamily: '-apple-system,"Segoe UI","Microsoft YaHei",sans-serif' },
      side: { width: '200px', flexShrink: 0, background: layer, borderRight: '1px solid ' + border, display: 'flex', flexDirection: 'column', padding: '12px 8px' },
      shop: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px', marginBottom: '12px' },
      shopAvatar: { width: '36px', height: '36px', borderRadius: '8px', background: BRAND, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', flexShrink: 0 },
      navItem: { display: 'flex', alignItems: 'center', gap: '8px', padding: '9px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', marginBottom: '2px', color: text },
      body: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
      header: { display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 20px', borderBottom: '1px solid ' + border, background: layer },
      hTitle: { fontSize: '16px', fontWeight: 700 },
      search: { flex: 1, maxWidth: '320px', padding: '7px 12px', borderRadius: '18px', border: '1px solid ' + border, background: bg, color: text, fontSize: '12px', outline: 'none' },
      btn: { padding: '7px 16px', borderRadius: '18px', background: BRAND, color: '#fff', cursor: 'pointer', fontSize: '12px', fontWeight: 600, border: 'none', whiteSpace: 'nowrap' },
      btnGhost: { padding: '6px 14px', borderRadius: '18px', border: '1px solid ' + border, background: layer, color: text, cursor: 'pointer', fontSize: '12px' },
      content: { flex: 1, overflowY: 'auto', padding: '20px' },
      cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '14px', marginBottom: '20px' },
      stat: { background: layer, border: '1px solid ' + border, borderRadius: '12px', padding: '16px' },
      statNum: { fontSize: '26px', fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 },
      statLabel: { fontSize: '12px', color: sub, marginTop: '4px' },
      statIcon: { fontSize: '20px', float: 'right', opacity: .8 },
      panel: { background: layer, border: '1px solid ' + border, borderRadius: '12px', padding: '16px', marginBottom: '16px' },
      panelTitle: { fontSize: '14px', fontWeight: 700, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' },
      tabs: { display: 'flex', gap: '4px', borderBottom: '1px solid ' + border, marginBottom: '16px' },
      tab: { padding: '8px 16px', cursor: 'pointer', fontSize: '13px', borderBottom: '2px solid transparent', color: sub, marginBottom: '-1px' },
      tabActive: { color: BRAND, borderBottomColor: BRAND, fontWeight: 600 },
      toolbar: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' },
      select: { padding: '6px 10px', borderRadius: '8px', border: '1px solid ' + border, background: layer, color: text, fontSize: '12px' },
      // 真实货架
      shelfUnit: { marginBottom: '24px' },
      shelfSign: { display: 'inline-flex', alignItems: 'center', gap: '8px', background: layer2, padding: '5px 14px', borderRadius: '6px 6px 0 0', fontSize: '13px', fontWeight: 700, border: '1px solid ' + border, borderBottom: 'none' },
      shelfBody: { border: '1px solid ' + border, borderRadius: '0 8px 8px 8px', background: 'linear-gradient(180deg,' + layer + ',' + layer2 + ')', padding: '0 16px' },
      plank: { display: 'flex', flexWrap: 'wrap', gap: '18px', alignItems: 'flex-end', padding: '18px 8px 0', position: 'relative', borderBottom: '7px solid ' + WOOD, boxShadow: '0 6px 8px -4px rgba(0,0,0,.35)', marginBottom: '10px', background: 'repeating-linear-gradient(90deg,transparent,transparent 60px,rgba(0,0,0,.02) 60px,rgba(0,0,0,.02) 61px)' },
      plankEdge: { position: 'absolute', left: 0, right: 0, bottom: '-7px', height: '7px', background: 'linear-gradient(180deg,' + WOOD + ',' + WOOD_DARK + ')' },
      product: { width: '132px', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', paddingBottom: '2px' },
      thumb: { width: '104px', height: '104px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '44px', boxShadow: '0 3px 6px rgba(0,0,0,.25)', border: '1px solid rgba(255,255,255,.15)', position: 'relative' },
      pName: { fontSize: '12px', fontWeight: 600, marginTop: '8px', textAlign: 'center', width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      priceTag: { fontSize: '13px', fontWeight: 800, color: BRAND, marginTop: '2px' },
      pMeta: { fontSize: '10px', color: sub, marginTop: '1px' },
      statusDot: { position: 'absolute', top: '6px', right: '6px', width: '10px', height: '10px', borderRadius: '50%', border: '2px solid #fff' },
      // 列表
      table: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' },
      th: { textAlign: 'left', padding: '10px 12px', borderBottom: '1px solid ' + border, color: sub, fontWeight: 600, background: layer2 },
      td: { padding: '10px 12px', borderBottom: '1px solid ' + border, verticalAlign: 'middle' },
      badge: { display: 'inline-block', fontSize: '11px', padding: '2px 8px', borderRadius: '10px', fontWeight: 600 },
      mini: { display: 'flex', alignItems: 'center', gap: '14px', padding: '6px 16px', borderTop: '1px solid ' + border, background: layer, fontSize: '12px', color: sub, cursor: 'pointer', width: '100%', boxSizing: 'border-box' },
      miniNum: { fontWeight: 800, color: text, fontVariantNumeric: 'tabular-nums' },
      empty: { padding: '50px', textAlign: 'center', color: sub },
      overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
      modal: { width: '600px', maxWidth: '92vw', maxHeight: '82vh', overflowY: 'auto', background: bg, border: '1px solid ' + border, borderRadius: '12px', padding: '20px' },
      drawer: { width: '620px', maxWidth: '94vw', height: '100%', background: bg, borderLeft: '1px solid ' + border, padding: '20px', overflowY: 'auto' },
      input: { padding: '7px 10px', borderRadius: '8px', border: '1px solid ' + border, background: layer, color: text, fontSize: '12px', outline: 'none' },
    }

    const TREND_PATH = '/project-steward/api/trend?days=7'
    // path -> 最近一次失败原因，成功即清除。api() 彻底失败时仍按历史约定返回 {}，
    // 所有调用方依赖该约定，因此失败原因必须记录在这里供看板如实提示。
    const apiFailures = new Map()
    async function api(path) {
      let lastError = ''
      for (let i = 0; i < 4; i++) {
        try {
          const r = await fetch(path, { cache: 'no-store' })
          if (r.ok) {
            const j = await r.json()
            if (j && (j.ok !== false) && !j.error) { apiFailures.delete(path); return j }
            lastError = j && j.error ? '服务端返回错误：' + (j.error.message || j.error) : '响应缺少预期字段'
          } else lastError = 'HTTP ' + r.status
        } catch (e) { lastError = '网络请求失败：' + String((e && e.message) || e) }
        await new Promise(res => setTimeout(res, 500 * (i + 1)))
      }
      apiFailures.set(path, lastError || '请求失败')
      return {}
    }
    async function post(path, body) { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json() }

    function useData() {
      const [data, setData] = useState({ projects: null, channels: [], summary: null, overview: null, gaps: [], trend: null })
      // TrendPanel 失败态：'loading' | 'ok' | 'stale'（展示旧数据）| 'error'（无任何数据）；
      // at = 最近一次成功加载时间，用于把旧数据标注清楚。
      const [trendStatus, setTrendStatus] = useState({ state: 'loading', error: '', at: 0 })
      const reload = useCallback(async () => {
        try {
          const [pj, sum, ov, gaps, tr] = await Promise.all([api('/project-steward/api/projects'), api('/project-steward/api/summary'), api('/project-steward/api/overview'), api('/project-steward/api/market/gaps'), api(TREND_PATH)])
          const trendValid = !tr.error && Array.isArray(tr.series)
          if (trendValid) setTrendStatus({ state: 'ok', error: '', at: Date.now() })
          else setTrendStatus(previous => ({ state: previous.at ? 'stale' : 'error', error: apiFailures.get(TREND_PATH) || '趋势接口未返回有效数据', at: previous.at }))
          setData(previous => ({
            projects: Array.isArray(pj.projects) ? pj.projects : previous.projects,
            channels: Array.isArray(pj.channels) ? pj.channels : previous.channels,
            summary: Array.isArray(sum.perProject) ? sum : previous.summary,
            overview: ov.counts || Array.isArray(ov.anomalies) ? ov : previous.overview,
            gaps: Array.isArray(gaps.gaps) ? gaps.gaps : previous.gaps,
            trend: trendValid ? tr : previous.trend,
          }))
        } catch (e) {
          // api() 本身不抛出；此处防御未来变更，并如实报告趋势失败。
          setTrendStatus(previous => ({ state: previous.at ? 'stale' : 'error', error: '数据刷新异常：' + String((e && e.message) || e), at: previous.at }))
        }
      }, [])
      useEffect(() => { reload(); const id = setInterval(reload, 30000); const onFocus = () => reload(); window.addEventListener('focus', onFocus); return () => { clearInterval(id); window.removeEventListener('focus', onFocus) } }, [reload])
      return { data, reload, trendStatus }
    }

    const statusOf = p => { const ls = p.listings || []; if (ls.some(l => l.status === 'listed')) return 'listed'; if (ls.some(l => l.status === 'reviewing' || l.status === 'submitted')) return 'reviewing'; if (ls.some(l => l.status === 'rejected')) return 'rejected'; if (ls.some(l => l.status === 'delisted')) return 'delisted'; return 'draft' }
    const Thumb = ({ p, size }) => { const m = TYPE_META[p.type] || { icon: '📦', color: '#8c8c8c' }; const st = statusOf(p); return h('div', { style: { ...T.thumb, width: size || 104, height: size || 104, background: 'linear-gradient(135deg,' + m.color + ',' + m.color + 'cc)' } }, m.icon, h('span', { style: { ...T.statusDot, background: C[st] } })) }

    // ---- 留言板（GitHub issues / issue 评论 / Discussions）----
    function CommentsBoard({ projectId, projectName, channelId, channelName, onClose }) {
      const [list, setList] = useState(null)
      useEffect(() => {
        const q = '/project-steward/api/comments?projectId=' + encodeURIComponent(projectId) + (channelId ? '&channelId=' + encodeURIComponent(channelId) : '') + '&limit=100'
        api(q).then(j => setList(Array.isArray(j.comments) ? j.comments : [])).catch(() => setList([]))
      }, [projectId, channelId])
      return h('div', { style: { ...T.overlay, zIndex: 1100 }, onClick: onClose }, h('div', { style: { ...T.modal, width: '560px' }, onClick: e => e.stopPropagation() },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' } },
          h('div', { style: { fontWeight: 700, fontSize: '16px' } }, '💬 留言板'),
          h('span', { style: { fontSize: '12px', color: sub } }, projectName + (channelName ? ' · ' + channelName : ' · 全部渠道')),
          h('span', { style: { ...T.btnGhost, marginLeft: 'auto', padding: '4px 12px' }, onClick: onClose }, '✕')),
        h('div', { style: { fontSize: '11px', color: sub, marginBottom: '10px' } }, '数据来源：GitHub issues + issue 评论 + Discussions 讨论；点「查看原帖 →」跳转对应页面。'),
        !list ? h('div', { style: T.empty }, '加载中…') : list.length === 0 ? h('div', { style: T.empty }, '暂无留言') :
        h('div', { style: { maxHeight: '55vh', overflowY: 'auto' } }, list.map(c => {
          const txt = String(c.text || '')
          const url = (txt.match(/https?:\/\/[^\s]+/) || [])[0] || ''
          const clean = url ? txt.replace(url, '').trim() : txt
          return h('div', { key: c.id, style: { padding: '9px 6px', borderBottom: '1px solid ' + border, fontSize: '12px' } },
            h('div', { style: { lineHeight: 1.65, color: text } }, clean || '（空）'),
            h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginTop: '4px', fontSize: '10.5px', color: sub } },
              h('span', null, String(c.at || '').slice(0, 16).replace('T', ' ')),
              url ? h('a', { href: url, target: '_blank', rel: 'noreferrer', style: { color: BRAND, textDecoration: 'none' } }, '查看原帖 →') : null))
        }))))
    }

    // ---- 店铺概况 ----
    // ---- 各商品运营情况（列表 + 点击打开详情）----
    function BreakdownPanel({ summary, projects, channels }) {
      // 只看真正上过架（有 listing 记录）或有运营数据的商品，避免把渠道导入的零数据研究仓库当成"上架商品"
      const listedIds = new Set()
      for (const p of (projects || [])) if ((p.listings || []).length) listedIds.add(p.id)
      const pp = (summary?.perProject || []).filter(p => listedIds.has(p.projectId) || (p.channels && p.channels.length > 0))
      const [sel, setSel] = useState(null)
      const [board, setBoard] = useState(null)
      const chName = id => (channels || []).find(c => c.id === id)?.name || { 'ch-npmjs': 'npm', 'ch-npmmirror': 'npmmirror', 'ch-github': 'GitHub', 'ch-dsh-market': 'DSH市场', 'ch-itch-io': 'itch', 'ch-steam': 'Steam' }[id] || id
      const isMarketCh = id => (channels || []).find(c => c.id === id)?.category === 'plugin-market'
      const sorted = [...pp].sort((a, b) => (b.downloadsCumulative || 0) - (a.downloadsCumulative || 0))
      const cell = (v, color) => h('td', { style: { ...T.td, color: color || text, fontWeight: 600 } }, count(v))
      const tdNum = (v, color) => h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: color || text } }, count(v))
      const chCat = id => (channels || []).find(c => c.id === id)?.category || ''
      const detail = sel && h('div', { style: T.overlay, onClick: () => setSel(null) }, h('div', { style: T.drawer, onClick: e => e.stopPropagation() },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' } },
          h('div', { style: { fontWeight: 700, fontSize: '17px' } }, sel.name),
          h('span', { style: { ...T.badge, background: BRAND_SOFT, color: BRAND } }, '销售统计'),
          h('span', { style: { ...T.btnGhost, padding: '4px 12px', marginLeft: 'auto' }, onClick: () => setSel(null) }, '✕')),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: '10px', marginBottom: '18px' } },
          [['下载合计', sel.downloadsCumulative, BRAND], ['浏览', sel.views, '#0ea5e9'], ['克隆', sel.clones, '#22a06b'], ['留言', sel.comments, '#f5a623']].map(([l, v, c]) => h('div', { key: l, style: { background: layer2, border: '1px solid ' + border, borderRadius: '10px', padding: '10px 12px', cursor: l === '留言' ? 'pointer' : 'default' }, onClick: l === '留言' ? () => setBoard({ projectId: sel.projectId, projectName: sel.name }) : undefined },
            h('div', { style: { fontSize: '11px', color: sub, marginBottom: '4px' } }, l),
            h('div', { style: { fontSize: '22px', fontWeight: 800, color: c, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 } }, count(v)), l === '留言' ? h('div', { style: { fontSize: '10px', color: sub } }, '点击查看留言板 →') : null))),
        h('div', { style: T.panelTitle }, '分渠道明细'),
        h('div', { style: { border: '1px solid ' + border, borderRadius: '12px', overflow: 'hidden', background: bg } },
          h('table', { style: { ...T.table, tableLayout: 'fixed' } },
            h('colgroup', null, h('col', { style: { width: '20%' } }), h('col', { style: { width: '15%' } }), h('col', { style: { width: '12%' } }), h('col', { style: { width: '17%' } }), h('col', { style: { width: '17%' } }), h('col', { style: { width: '19%' } })),
            h('thead', null, h('tr', null, ['渠道', '下载', '昨日', '浏览', '克隆', '留言'].map((x, i) => h('th', { key: x, style: { ...T.th, fontSize: '11px', padding: '9px 8px', textAlign: i === 0 ? 'left' : 'right', whiteSpace: 'nowrap' } }, x)))),
            h('tbody', null, (sel.channels || []).map((c, i) => {
              const cat = chCat(c.channelId)
              const numTd = (v, color) => h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: color || text } }, count(v))
              const dashTd = h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', color: sub } }, '—')
              return h('tr', { key: i, style: { background: i % 2 ? 'transparent' : 'rgba(127,127,127,.05)' } },
                h('td', { style: { ...T.td, padding: '10px 8px' } }, h('span', { style: { ...T.badge, background: BRAND_SOFT, color: BRAND } }, chName(c.channelId))),
                cat === 'plugin-market'
                  ? h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: sub }, title: '官方市场统计窗口 ' + (c.marketSinceMs ? new Date(c.marketSinceMs).toISOString().slice(0, 10) : '?') + ' ~ ' + (c.marketUntilMs ? new Date(c.marketUntilMs).toISOString().slice(0, 10) : '?') + '（npm ' + count(c.marketDownloadsNpm || 0) + ' + npmmirror ' + count(c.marketDownloadsNpmmirror || 0) + '；仅参考，不计入合计）' }, count(c.downloads))
                  : numTd(c.downloads || 0),
                // 魔搭只提供累计口径（平台无每日明细接口）→ 昨日显示「—」，不写 0 也不臆造增量
                cat === 'model-community' ? dashTd : numTd(c.downloadsYesterday || 0, (c.downloadsYesterday || 0) > 0 ? C.listed : sub),
                cat === 'source-repo' ? h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: text }, title: '昨日浏览 ' + count(c.viewsYesterday || 0) }, count(c.views || 0)) : numTd(0),
                cat === 'source-repo' ? h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: text }, title: '昨日克隆 ' + count(c.clonesYesterday || 0) }, count(c.clones || 0)) : numTd(0),
                cat === 'source-repo' ? h('td', { style: { ...T.td, padding: '10px 8px', textAlign: 'right', cursor: 'pointer' }, title: '点击查看该渠道留言板', onClick: () => setBoard({ projectId: sel.projectId, projectName: sel.name, channelId: c.channelId, channelName: chName(c.channelId) }) },
                  h('span', { style: { color: (c.comments || 0) > 0 ? BRAND : sub, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textDecoration: 'underline dotted', textUnderlineOffset: '2px' } }, count(c.comments))) : numTd(0))
            })))),
        h('div', { style: { fontSize: '10.5px', color: sub, marginTop: '12px', lineHeight: 1.7, padding: '0 2px' } },
          '下载合计 = npm + npmmirror + 魔搭（npm 含命令行安装；npmmirror 为镜像渠道；魔搭=ModelScope 国内镜像仓库的下载计数）。DSH市场 = 官方插件市场的统计快照（= npm + npmmirror，同一份下载的另一种展示），只显示参考、不计入下载合计。昨日：npm = npm last-day；npmmirror = npmmirror last-day；DSH市场昨日 = npm 昨日 + npmmirror 昨日（参考）；魔搭只提供累计下载（平台无每日明细接口），昨日显示「—」；GitHub 无下载指标，昨日显示 0，昨日浏览/克隆见鼠标悬停提示；均约 1 天延迟。浏览/克隆/留言来自 GitHub；渠道本身不提供的指标统一显示 0（不是缺失）。')))
      return h('div', { style: T.panel },
        h('div', { style: T.panelTitle }, '📊 销售统计（各商品运营情况）', h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, '点击商品行打开分渠道详情')),
        sorted.length === 0 ? h('div', { style: { color: sub, fontSize: '12px' } }, '暂无采集数据。') :
        h('div', { style: { border: '1px solid ' + border, borderRadius: '12px', overflow: 'hidden' } },
          h('table', { style: { ...T.table, tableLayout: 'fixed' } },
            h('colgroup', null, h('col', { style: { width: '40%' } }), h('col', { style: { width: '14%' } }), h('col', { style: { width: '12%' } }), h('col', { style: { width: '12%' } }), h('col', { style: { width: '12%' } }), h('col', { style: { width: '10%' } })),
            h('thead', null, h('tr', null, ['商品', '下载', '浏览', '克隆', '留言', ''].map((x, i) => h('th', { key: i, style: { ...T.th, fontSize: '11px', padding: '9px 12px', textAlign: i === 0 ? 'left' : (i === 5 ? 'right' : 'right'), whiteSpace: 'nowrap' } }, x)))),
            h('tbody', null, sorted.map((p, i) => h('tr', { key: p.projectId, style: { cursor: 'pointer', background: i === 0 ? BRAND_SOFT : (i % 2 ? 'transparent' : 'rgba(127,127,127,.04)') }, onClick: () => setSel(p) },
              h('td', { style: { ...T.td, padding: '10px 12px', fontWeight: 700 } }, h('span', { style: { color: sub, fontSize: '11px', marginRight: '6px', fontVariantNumeric: 'tabular-nums' } }, '#' + (i + 1)), p.name, i === 0 ? ' 🏆' : ''),
              h('td', { style: { ...T.td, padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: BRAND, fontVariantNumeric: 'tabular-nums' } }, count(p.downloadsCumulative)),
              tdNum(p.views), tdNum(p.clones),
              h('td', { style: { ...T.td, padding: '10px 12px', textAlign: 'right', cursor: 'pointer' }, title: '点击查看留言板', onClick: e => { e.stopPropagation(); setBoard({ projectId: p.projectId, projectName: p.name }) } },
                h('span', { style: { color: (p.comments || 0) > 0 ? BRAND : text, fontWeight: 600, fontVariantNumeric: 'tabular-nums', textDecoration: 'underline dotted', textUnderlineOffset: '2px' } }, count(p.comments))),
              h('td', { style: { ...T.td, padding: '10px 12px', textAlign: 'right' } }, h('span', { style: { color: BRAND, fontSize: '12px' } }, '详情 →'))))))),
        detail,
        board ? h(CommentsBoard, { ...board, onClose: () => setBoard(null) }) : null)
    }

    function dashboardMetric(summary, field, channelField = field) {
      const reported = summary?.totals?.[field]
      if (Number.isFinite(reported)) return reported
      if (!Array.isArray(summary?.perProject)) return

      let total = 0
      for (const project of summary.perProject) {
        const subtotal = project[field]
        if (Number.isFinite(subtotal)) {
          total += subtotal
          continue
        }
        if (!Array.isArray(project.channels)) return
        for (const channel of project.channels) {
          const value = channel[channelField]
          if (!Number.isFinite(value)) return
          total += value
        }
      }
      return total
    }

    function dashboardListingCounts(projects) {
      if (!projects) return {}
      let listed = 0, listedListings = 0
      for (const project of projects) {
        const listings = project.listings ?? project.channels
        if (!Array.isArray(listings) || listings.some(l => typeof l.status !== 'string')) return {}
        const active = listings.filter(l => l.status === 'listed').length
        if (active > 0) listed++
        listedListings += active
      }
      return { listed, listedListings }
    }

    // ---- 近 7 天数据与增长曲线 ----
    function TrendPanel({ trend, trendStatus, onRetry }) {
      const [metric, setMetric] = useState('downloads')
      const [mode, setMode] = useState('daily')
      const [pid, setPid] = useState('all')
      const METRICS = [
        ['downloads', '下载合计', BRAND],
        ['npm', 'npm', '#5b6cff'],
        ['npmmirror', 'npmmirror', '#22a06b'],
        ['modelscope', '魔搭', '#b06bff'],
        ['views', '浏览', '#0ea5e9'],
        ['clones', '克隆', '#a855f7'],
      ]
      const title = '📈 近 7 天数据与增长曲线'
      const failed = trendStatus && (trendStatus.state === 'stale' || trendStatus.state === 'error')
      if (!trend || !Array.isArray(trend.series) || !trend.series.length) {
        return h('div', { style: T.panel }, h('div', { style: T.panelTitle }, title),
          failed
            ? h('div', { style: { fontSize: '12px', color: C.rejected } }, '⚠️ 趋势数据加载失败：' + (trendStatus.error || '未知原因') + '（每 30 秒自动重试）')
            : h('div', { style: { fontSize: '12px', color: sub } }, trendStatus && trendStatus.state === 'loading' ? '加载中…' : '暂无近 7 天数据'))
      }
      const proj = pid === 'all' ? null : (trend.perProject || []).find(p => p.projectId === pid)
      const series = (proj ? proj.series : trend.series) || []
      const sel = METRICS.find(m => m[0] === metric) || METRICS[0]
      const sums = proj ? proj.sums : { downloads: trend.summary.downloads7, npm: trend.summary.npm, npmmirror: trend.summary.npmmirror, modelscope: trend.summary.modelscope, market: trend.summary.market, views: trend.summary.views, clones: trend.summary.clones }
      const prevSums = proj ? proj.previous : trend.previous
      const curVal = Number(sums[metric]) || 0
      const prevVal = Number((prevSums || {})[metric]) || 0
      const raw = series.map(r => Number(r[metric]) || 0)
      const values = mode === 'sum' ? raw.reduce((acc, v) => { acc.push((acc.length ? acc[acc.length - 1] : 0) + v); return acc }, []) : raw
      const labels = series.map(r => String(r.date).slice(5))
      const maxV = Math.max(...values, 1)
      const W = 640, H = 180, padL = 44, padR = 14, padT = 14, padB = 24
      const iw = W - padL - padR, ih = H - padT - padB
      const pts = values.map((v, i) => [padL + (values.length > 1 ? (iw * i) / (values.length - 1) : iw / 2), padT + ih - (v / maxV) * ih])
      const line = pts.length < 2 ? '' : pts.reduce((d, p, i) => {
        if (i === 0) return 'M ' + p[0] + ' ' + p[1]
        const p0 = pts[i - 2] || p, p1 = pts[i - 1], p2 = p, p3 = pts[i + 1] || p
        const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6
        const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6
        return d + ' C ' + c1x + ' ' + c1y + ', ' + c2x + ' ' + c2y + ', ' + p2[0] + ' ' + p2[1]
      }, '')
      const baseY = padT + ih
      const area = line ? line + ' L ' + pts[pts.length - 1][0] + ' ' + baseY + ' L ' + pts[0][0] + ' ' + baseY + ' Z' : ''
      const fmtV = v => v >= 10000 ? (v / 10000).toFixed(1) + 'w' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v)
      const grid = [0, 0.25, 0.5, 0.75, 1].map(t => {
        const y = padT + ih - t * ih
        return h('g', { key: t },
          h('line', { x1: padL, y1: y, x2: padL + iw, y2: y, stroke: border, strokeWidth: 1, strokeDasharray: t === 0 ? undefined : '3 3' }),
          h('text', { x: padL - 6, y: y + 3, textAnchor: 'end', fontSize: 10, fill: sub }, fmtV(Math.round(maxV * t))))
      })
      const chart = h('svg', { viewBox: '0 0 ' + W + ' ' + H, style: { width: '100%', maxWidth: '680px', height: 'auto', display: 'block', margin: '0 auto' } },
        grid,
        area ? h('path', { d: area, fill: sel[2] + '22', stroke: 'none' }) : null,
        line ? h('path', { d: line, fill: 'none', stroke: sel[2], strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' }) : null,
        pts.map((p, i) => h('g', { key: i },
          h('circle', { cx: p[0], cy: p[1], r: 3.5, fill: '#fff', stroke: sel[2], strokeWidth: 2 }),
          h('text', { x: p[0], y: p[1] - 8, textAnchor: 'middle', fontSize: 10, fontWeight: 700, fill: sel[2] }, fmtV(values[i])),
          h('text', { x: p[0], y: H - 8, textAnchor: 'middle', fontSize: 10, fill: sub }, labels[i]))))
      const peakVal = Math.max(...raw)
      const peakIdx = raw.indexOf(peakVal)
      const deltaVal = curVal - prevVal
      const deltaText = (deltaVal > 0 ? '+' : '') + count(deltaVal)
      const card = (label, value, note, color) => h('div', { key: label, style: { ...T.stat, flex: '1', minWidth: '140px', padding: '10px 12px', borderRadius: '10px' } },
        h('div', { style: { ...T.statLabel, fontSize: '11px' } }, label),
        h('div', { style: { ...T.statNum, fontSize: '18px', color: color || text } }, value),
        note ? h('div', { style: { fontSize: '10px', color: sub, marginTop: '2px' } }, note) : null)
      const tableSum = k => series.reduce((a, r) => a + (Number(r[k]) || 0), 0)
      const tdCell = (v, left, style) => h('td', { style: { ...T.td, padding: '6px 8px', textAlign: left ? 'left' : 'right', ...(style || {}) } }, v)
      return h('div', { style: T.panel },
        failed ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '7px 10px', marginBottom: '10px', border: '1px solid ' + C.rejected, borderRadius: '8px', background: 'rgba(229,72,77,.08)', fontSize: '12px', color: C.rejected } },
          h('span', null, '⚠️ 趋势数据刷新失败：' + (trendStatus.error || '未知原因')),
          trendStatus.at ? h('span', { style: { color: sub } }, '下方为 ' + new Date(trendStatus.at).toLocaleString() + ' 成功加载的数据（窗口 ' + trend.start + ' ~ ' + trend.end + '）') : null,
          onRetry ? h('span', { style: { ...T.btnGhost, marginLeft: 'auto', padding: '2px 10px', cursor: 'pointer' }, onClick: onRetry }, '重试') : null) : null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          h('div', { style: T.panelTitle }, title),
          h('span', { style: { fontSize: '11px', color: sub } }, '近 ' + trend.days + ' 天（' + trend.start + ' ~ ' + trend.end + '）'),
          h('select', { style: { ...T.select, marginLeft: 'auto', minWidth: '170px' }, value: pid, onChange: e => setPid(e.target.value) },
            h('option', { value: 'all' }, '全部项目（合计）'),
            (trend.perProject || []).map(p => h('option', { key: p.projectId, value: p.projectId }, p.name)))),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } },
          METRICS.map(m => h('span', { key: m[0], style: { ...T.btnGhost, padding: '3px 10px', cursor: 'pointer', ...(metric === m[0] ? { borderColor: BRAND, color: BRAND } : {}) }, onClick: () => setMetric(m[0]) }, m[1])),
          h('label', { style: { marginLeft: 'auto', fontSize: '11px', color: sub, display: 'flex', gap: '4px', alignItems: 'center', cursor: 'pointer' } },
            h('input', { type: 'checkbox', checked: mode === 'sum', onChange: e => setMode(e.target.checked ? 'sum' : 'daily') }), '累计曲线')),
        h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' } },
          card('近 7 天' + sel[1], count(curVal), '', sel[2]),
          card('日均', count(Math.round(curVal / (series.length || 1))), '', sel[2]),
          card('峰值日', peakVal > 0 ? labels[peakIdx] + ' · ' + count(peakVal) : '0', '', sel[2]),
          card('较前 7 天', deltaText, prevVal > 0 ? '前 7 天 ' + count(prevVal) : '前期无数据', deltaVal >= 0 ? C.listed : C.rejected)),
        h('div', { style: { border: '1px solid ' + border, borderRadius: '10px', padding: '8px 8px 4px', background: layer2, marginBottom: '12px' } }, chart),
        h('div', { style: { border: '1px solid ' + border, borderRadius: '10px', overflow: 'auto' } },
          h('table', { style: { ...T.table, minWidth: '640px' } },
            h('thead', null, h('tr', null, ['日期', '下载合计', 'npm', 'npmmirror', '魔搭', 'DSH市场', '浏览', '克隆', '留言'].map((x, i) => h('th', { key: x, style: { ...T.th, textAlign: i === 0 ? 'left' : 'right', fontSize: '11px' } }, x)))),
            h('tbody', null, series.map(r => h('tr', { key: r.date },
              tdCell(r.date, true),
              tdCell(count(r.downloads), false, { fontWeight: 700, color: BRAND }),
              tdCell(count(r.npm)), tdCell(count(r.npmmirror)), tdCell(count(r.modelscope)), tdCell(count(r.market)),
              tdCell(count(r.views)), tdCell(count(r.clones)), tdCell(count(r.comments))))),
            h('tfoot', null, h('tr', null,
              tdCell('合计', true, { fontWeight: 700 }),
              ['downloads', 'npm', 'npmmirror', 'modelscope', 'market', 'views', 'clones', 'comments'].map(k => tdCell(count(tableSum(k)), false, { fontWeight: 700, color: k === 'downloads' ? BRAND : text })))))),
        h('div', { style: { fontSize: '10.5px', color: sub, marginTop: '8px', lineHeight: 1.7 } },
          '每日新增：下载合计 = npm + npmmirror + 魔搭（DSH市场 = 同一份数据的市场快照参考，不重复计入）；npm / npmmirror 来自官方 range 数据（失败时回退台账「昨日」值）；魔搭来自采集台账快照（平台只提供累计下载，每日新增按相邻两日快照差值计算，单次采集当日记 0）；GitHub 浏览/克隆为每日新增；留言为当日累计快照。切换指标查看各渠道曲线，勾选「累计曲线」查看累计增长。'))
    }

    function Dashboard({ data, trendStatus, reload, goShelf, goVersions }) {
      const metric = (field, channelField) => dashboardMetric(data.summary, field, channelField)
      const ov = data.overview || {}
      const fallback = dashboardListingCounts(data.projects)
      const listed = ov.counts?.listed ?? fallback.listed
      const listedListings = ov.counts?.listedListings ?? fallback.listedListings
      const change = n => '+' + count(n)
      const revenue = metric('revenue')
      const stats = [
        { label: '在售商品', value: count(listed), note: count(listedListings) + ' 条渠道上架记录', icon: '🏪', color: BRAND },
        { label: '下载', period: '累计', value: count(metric('downloadsCumulative', 'downloads') ?? data.summary?.totals?.downloads), delta: metric('downloadsYesterday') ?? null, deltaLabel: '最近报告日', note: 'npm + npmmirror + 魔搭（DSH市场为同口径快照，不重复计入）', icon: '⬇️', color: '#5b6cff' },
        { label: '浏览', period: '近 14 天', value: count(metric('views')), delta: metric('viewsYesterday') ?? null, deltaLabel: '昨日增加', icon: '👁️', color: '#0ea5e9' },
        { label: '留言', value: count(metric('comments')), note: '克隆 ' + count(metric('clones')) + ' · 昨日 ' + change(metric('clonesYesterday')), icon: '💬', color: '#22a06b' },
        { label: '累计收入', value: revenue == null ? '0' : money(revenue), icon: '💰', color: '#f5a623' },
      ]
      const anomalies = ov.anomalies || []
      return h('div', null,
        h('div', { style: T.cards }, stats.map(s => h('div', { key: s.label, style: T.stat },
          h('span', { style: T.statIcon }, s.icon),
          h('div', { style: T.statLabel }, s.label),
          s.delta !== undefined
            ? h('div', { style: { display: 'flex', gap: '14px', marginTop: '4px' } },
                h('div', null, h('div', { style: { ...T.statNum, color: s.color } }, s.value), h('div', { style: { fontSize: '10px', color: sub } }, s.period)),
                h('div', { style: { borderLeft: '1px solid ' + border, paddingLeft: '14px' } }, h('div', { style: { ...T.statNum, color: s.delta > 0 ? C.listed : sub } }, change(s.delta)), h('div', { style: { fontSize: '10px', color: sub } }, s.deltaLabel)))
            : h('div', { style: { ...T.statNum, color: s.color } }, s.value),
          s.note ? h('div', { style: { fontSize: '10px', color: sub, marginTop: '3px' } }, s.note) : null))),
        h(BreakdownPanel, { summary: data.summary, projects: data.projects, channels: data.channels }),
        h(TrendPanel, { trend: data.trend, trendStatus, onRetry: reload }),
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '🧬 版本管理', h('span', { style: { ...T.btnGhost, marginLeft: 'auto', padding: '4px 12px' }, onClick: () => goVersions() }, '查看全部版本 / 回滚 →')),
          h('div', { style: { maxHeight: '280px', overflowY: 'auto' } }, (data.projects || []).map(p => h('div', { key: p.id, style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 6px', borderBottom: '1px solid ' + border, cursor: 'pointer', fontSize: '12px' }, onClick: () => goVersions(p.id) },
            h('span', { style: { fontWeight: 600 } }, p.name),
            h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, '当前版本 ' + (p.currentVersion ? 'v' + p.currentVersion : (p.lastRelease ? 'v' + p.lastRelease.version : '未发布'))),
            h('span', { style: { color: BRAND, fontSize: '11px' } }, '版本 / 回滚 →'))))),
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '⚠️ 待处理异常', anomalies.length ? h('span', { style: { ...T.badge, background: 'rgba(229,72,77,.12)', color: C.rejected } }, anomalies.length) : null),
          anomalies.length === 0 ? h('div', { style: { color: sub, fontSize: '12px' } }, '一切正常，暂无异常 🎉') :
          anomalies.map((a, i) => h('div', { key: i, style: { display: 'flex', gap: '8px', padding: '6px 0', borderBottom: '1px solid ' + border, fontSize: '12px' } }, h('span', { style: { color: C.rejected } }, '●'), h('span', null, { 'blocked-run': '发布阻断', 'rejected-listing': '上架被拒', 'expired-reminder': '提醒过期' }[a.kind] || a.kind), h('span', { style: { color: sub, marginLeft: 'auto' } }, a.projectId)))),
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '📦 商品分类'),
          h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap' } }, Object.entries(ov.counts?.byType || {}).map(([type, n]) => { const m = TYPE_META[type] || { icon: '📦', label: type }; return h('div', { key: type, style: { ...T.stat, flex: '1', minWidth: '120px', cursor: 'pointer' }, onClick: goShelf }, h('div', { style: { fontSize: '22px' } }, m.icon), h('div', { style: { fontWeight: 700, marginTop: '4px' } }, m.label), h('div', { style: T.statLabel }, n + ' 件商品')) }))))
    }

    // ---- 真实货架视图 ----
    function ShelfVisual({ projects, channels, onOpen }) {
      const groups = {}
      for (const p of projects) { const key = (TYPE_META[p.type] || {}).label || '其他区'; (groups[key] = groups[key] || []).push(p) }
      if (!Object.keys(groups).length) return h('div', { style: T.empty }, '货架空空如也。点右上角「＋ 扫描纳管」把项目摆上货架。')
      return h('div', null, Object.entries(groups).map(([name, ps]) => {
        const m = Object.values(TYPE_META).find(x => x.label === name) || { icon: '📦' }
        // 每层货架放 6 件
        const planks = []
        for (let i = 0; i < ps.length; i += 6) planks.push(ps.slice(i, i + 6))
        return h('div', { key: name, style: T.shelfUnit },
          h('div', { style: T.shelfSign }, m.icon + ' ' + name, h('span', { style: { color: sub, fontWeight: 400, fontSize: '11px' } }, ps.length + ' 件')),
          h('div', { style: T.shelfBody }, planks.map((plank, pi) => h('div', { key: pi, style: T.plank },
            plank.map(p => h('div', { key: p.id, style: T.product, onClick: () => onOpen(p), title: p.name },
              h(Thumb, { p }),
              h('div', { style: T.pName }, p.name),
              h('div', { style: T.priceTag }, money(p.metrics?.revenue)),
              h('div', { style: T.pMeta }, '⬇' + fmt(p.metrics?.downloads) + ' · 👁' + fmt(p.metrics?.views)),
              h('div', { style: { ...T.badge, background: (C[statusOf(p)] || C.draft) + '22', color: C[statusOf(p)] || C.draft, marginTop: '3px' } }, STATUS_LABEL[statusOf(p)]))),
            h('div', { style: T.plankEdge })))))
      }))
    }

    // ---- 列表视图（淘宝商品管理风格）----
    function ListView({ projects, channels, onOpen }) {
      const chName = id => (channels.find(c => c.id === id) || {}).name || id
      if (!projects.length) return h('div', { style: T.empty }, '暂无商品')
      return h('table', { style: T.table }, h('thead', null, h('tr', null, ['商品', '类型', '版本', '渠道', '⬇下载', '👁浏览', '💬留言', '💰收入', '状态', '操作'].map(x => h('th', { key: x, style: T.th }, x)))),
        h('tbody', null, projects.map(p => { const st = statusOf(p); const m = TYPE_META[p.type] || { icon: '📦', label: p.type }; return h('tr', { key: p.id },
          h('td', { style: T.td }, h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, h(Thumb, { p, size: 40 }), h('span', { style: { fontWeight: 600 } }, p.name))),
          h('td', { style: T.td }, m.icon + ' ' + m.label),
          h('td', { style: T.td }, (p.lastRelease && p.lastRelease.version) || '—'),
          h('td', { style: T.td }, (p.channels || []).map(c => chName(c.channelId)).join(', ') || '—'),
          h('td', { style: T.td }, fmt(p.metrics?.downloads)),
          h('td', { style: T.td }, fmt(p.metrics?.views)),
          h('td', { style: T.td }, fmt(p.metrics?.comments)),
          h('td', { style: { ...T.td, color: BRAND, fontWeight: 700 } }, money(p.metrics?.revenue)),
          h('td', { style: T.td }, h('span', { style: { ...T.badge, background: (C[st] || C.draft) + '22', color: C[st] || C.draft } }, STATUS_LABEL[st])),
          h('td', { style: T.td }, h('span', { style: { color: BRAND, cursor: 'pointer' }, onClick: () => onOpen(p) }, '管理'))) })))
    }

    // ---- 商品货架页 ----
    function ProductsPage({ data, onOpen, onScan, query }) {
      const [tab, setTab] = useState('all')
      const [mode, setMode] = useState('shelf')
      const [q, setQ] = useState(query || '')
      useEffect(() => { setQ(query || '') }, [query])
      const [cat, setCat] = useState('all')
      const all = data.projects || []
      const counts = { all: all.length, listed: 0, reviewing: 0, draft: 0, delisted: 0, rejected: 0 }
      for (const p of all) counts[statusOf(p)] = (counts[statusOf(p)] || 0) + 1
      let ps = all
      if (tab !== 'all') ps = ps.filter(p => tab === 'reviewing' ? (statusOf(p) === 'reviewing') : statusOf(p) === tab)
      if (cat !== 'all') ps = ps.filter(p => (TYPE_META[p.type] || {}).label === cat)
      if (q) { const ql = q.toLowerCase(); ps = ps.filter(p => [p.name, p.notes, ...(p.tags || [])].filter(Boolean).join(' ').toLowerCase().includes(ql)) }
      const cats = [...new Set(all.map(p => (TYPE_META[p.type] || {}).label || '其他区'))]
      const TABS = [['all', '全部'], ['listed', '出售中'], ['reviewing', '审核中'], ['draft', '待上架'], ['rejected', '审核拒绝'], ['delisted', '已下架']]
      return h('div', null,
        h('div', { style: T.tabs }, TABS.map(([k, label]) => h('div', { key: k, style: { ...T.tab, ...(tab === k ? T.tabActive : {}) }, onClick: () => setTab(k) }, label + (counts[k] ? ' ' + counts[k] : '')))),
        h('div', { style: T.toolbar },
          h('input', { style: { ...T.search, maxWidth: '240px' }, placeholder: '搜索商品名称…', value: q, onChange: e => setQ(e.target.value) }),
          h('select', { style: T.select, value: cat, onChange: e => setCat(e.target.value) }, h('option', { value: 'all' }, '全部分类'), cats.map(c => h('option', { key: c, value: c }, c))),
          h('div', { style: { marginLeft: 'auto', display: 'flex', gap: '6px' } },
            h('span', { style: { ...T.btnGhost, ...(mode === 'shelf' ? { borderColor: BRAND, color: BRAND } : {}) }, onClick: () => setMode('shelf') }, '🛒 货架视图'),
            h('span', { style: { ...T.btnGhost, ...(mode === 'list' ? { borderColor: BRAND, color: BRAND } : {}) }, onClick: () => setMode('list') }, '☰ 列表视图'))),
        mode === 'shelf' ? h(ShelfVisual, { projects: ps, channels: data.channels, onOpen }) : h(ListView, { projects: ps, channels: data.channels, onOpen }))
    }

    // ---- 雷达图（多维对比形状图）----
    function RadarChart({ radar }) {
      if (!radar || !radar.dimensions?.length) return null
      const dims = radar.dimensions, N = dims.length
      const cx = 150, cy = 150, R = 105
      const pt = (i, v) => { const a = (-90 + i * 360 / N) * Math.PI / 180; return [cx + v * R * Math.cos(a), cy + v * R * Math.sin(a)] }
      const poly = vals => vals.map((v, i) => pt(i, Math.max(0.02, v)).join(',')).join(' ')
      const grid = [0.25, 0.5, 0.75, 1].map(l => h('polygon', { key: l, points: poly(dims.map(() => l)), fill: 'none', stroke: 'var(--dsw-alias-border-l1)', strokeWidth: 1 }))
      const axes = dims.map((d, i) => { const [x, y] = pt(i, 1); const [lx, ly] = pt(i, 1.18); return h('g', { key: i }, h('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: 'var(--dsw-alias-border-l1)', strokeWidth: 1 }), h('text', { x: lx, y: ly, fontSize: 11, fill: 'var(--dsw-alias-label-secondary)', textAnchor: 'middle', dominantBaseline: 'middle' }, d)) })
      const colors = ['#ff5000', '#5b6cff', '#22a06b', '#a855f7', '#0ea5e9', '#f5a623']
      const series = (radar.series || []).slice(0, 6).map((s, si) => h('polygon', { key: si, points: poly(s.values), fill: colors[si] + (s.isMine ? '55' : '22'), stroke: colors[si], strokeWidth: s.isMine ? 2.5 : 1.5 }))
      const legend = (radar.series || []).slice(0, 6).map((s, si) => h('span', { key: si, style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', marginRight: '10px', fontWeight: s.isMine ? 700 : 400 } }, h('span', { style: { width: 10, height: 10, borderRadius: 2, background: colors[si], display: 'inline-block' } }), s.name + (s.isMine ? '（我的）' : '')))
      return h('div', null, h('svg', { viewBox: '0 0 300 300', style: { width: '100%', maxWidth: '340px', display: 'block', margin: '0 auto' } }, grid, axes, series), h('div', { style: { textAlign: 'center', marginTop: '6px' } }, legend))
    }

    // ---- 功能逐项对比矩阵 ----
    function FeatureMatrix({ fc }) {
      if (!fc || !fc.matrix?.length) return null
      const rows = fc.rows?.length ? fc.rows : Object.keys(fc.matrix[0].caps || {})
      return h('table', { style: T.table },
        h('thead', null, h('tr', null, h('th', { style: T.th }, '功能（按我的插件逐项）'), fc.matrix.map((m, i) => h('th', { key: i, style: { ...T.th, textAlign: 'center', color: m.isMine ? BRAND : sub, fontWeight: m.isMine ? 800 : 600 } }, m.isMine ? '★ ' + m.name : m.name)))),
        h('tbody', null, rows.map(cap => h('tr', { key: cap },
          h('td', { style: { ...T.td, fontWeight: 600 } }, cap),
          fc.matrix.map((m, i) => h('td', { key: i, style: { ...T.td, textAlign: 'center', background: m.isMine ? BRAND_SOFT : 'transparent' } }, m.caps?.[cap] ? h('span', { style: { color: C.listed, fontWeight: 800 } }, '✓') : h('span', { style: { color: sub } }, '—')))))))
    }

    // ---- 市场空白表（多因子）----
    function GapTable({ gaps }) {
      if (!gaps.length) return h('div', { style: { color: sub, fontSize: '12px' } }, '暂无机会数据。点「刷新空白」实搜各细分市场的需求与竞争。')
      const head = ['细分方向', '需求热度', '竞争强度', '机会分', '判定', '依据与建议']
      const scoreColor = v => (v >= 60 ? C.listed : v >= 30 ? C.reviewing : v >= 15 ? C.reviewing : sub)
      const rows = gaps.map(g => {
        const ev = (g.evidence || []).slice(0, 3).map(e => e.name).join(' · ')
        return h('tr', { key: g.id },
          h('td', { style: { ...T.td, fontWeight: 600 } }, g.niche || g.category),
          h('td', { style: T.td, title: g.demandEvidence || '' }, g.demandScore == null ? '—' : g.demandScore + '/100'),
          h('td', { style: T.td, title: g.competitionEvidence || '' }, g.competitionScore == null ? '—' : g.competitionScore + '/100'),
          h('td', { style: { ...T.td, fontWeight: 800, color: scoreColor(g.gapScore) } }, g.gapScore),
          h('td', { style: { ...T.td, fontWeight: 600 } }, g.grade || '—'),
          h('td', { style: { ...T.td, fontSize: '11px', lineHeight: 1.6 } },
            h('div', null, g.action || g.opportunity || ''),
            g.demandEvidence ? h('div', { style: { color: sub, marginTop: '2px' } }, g.demandEvidence) : null,
            ev ? h('div', { style: { color: sub, marginTop: '2px' } }, '头部：' + ev) : null))
      })
      return h('div', null,
        h('div', { style: { fontSize: '11px', color: sub, marginBottom: '8px', lineHeight: 1.8 } },
          '怎么读：',
          h('b', null, '需求热度'), '（0–100）＝有多少人在用：GitHub 前 5 仓库 star 合计换算（10 万★=100 分），另参考 npm 前 5 月下载、魔搭前 5 下载。',
          h('b', null, '竞争强度'), '（0–100）＝头部有多强：GitHub 第 1 名 star 换算（10 万★=100 分）。',
          h('b', null, '机会分'), '＝ 需求热度 ×（1 − 竞争强度/100），越高越值得切入。',
          '「—」= 数据源没取到（不代表 0）。鼠标停在分数上看原始依据。'),
        h('table', { style: T.table }, h('thead', null, h('tr', null, head.map(x => h('th', { key: x, style: T.th }, x)))), h('tbody', null, rows)))
    }

    // ---- 市场情报（竞品对比 + 市场空白）----
    // ---- DSH 插件周榜（官方市场下载排名 + 我的商品位次）----
    function RankingPanel() {
      const [rk, setRk] = useState(null)
      const [busy, setBusy] = useState(false)
      const load = f => api('/project-steward/api/market/ranking' + (f ? '?force=1' : '')).then(j => setRk(j.ranking)).catch(() => {})
      useEffect(() => { load(false) }, [])
      const refresh = async () => { setBusy(true); await load(true); setBusy(false) }
      return h('div', { style: T.panel },
        h('div', { style: T.panelTitle }, '🏆 DSH 插件周榜', h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, rk ? '共 ' + rk.total + ' 个插件 · 数据来自官方市场' : ''), h('span', { style: { ...T.btnGhost, marginLeft: '8px' }, onClick: refresh }, busy ? '…' : '⟳')),
        !rk ? h('div', { style: { color: sub, fontSize: '12px' } }, '加载排名中…') :
        h('div', null,
          h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' } }, (rk.mine || []).map(m => h('div', { key: m.name, style: { ...T.badge, padding: '6px 12px', background: BRAND_SOFT, color: BRAND, fontSize: '12px' } }, m.name + '：第 ' + (m.rank ?? '—') + ' 名 · ' + count(m.downloads) + ' 下载'))),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: '8px' } }, (rk.top || []).map(t => h('div', { key: t.rank, style: { display: 'flex', alignItems: 'center', gap: '8px', border: '1px solid ' + border, borderRadius: '8px', padding: '8px 10px', background: '#222' } },
            h('span', { style: { fontWeight: 800, color: t.rank <= 3 ? BRAND : sub, width: '20px' } }, t.rank),
            h('span', { style: { flex: 1, fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, t.name),
            h('span', { style: { fontSize: '12px', fontWeight: 700 } }, count(t.downloads)))))))
    }

    // ---- 深度洞察：功能矩阵反推护城河/同质化 + 战略建议 ----
    function EvaluationPanel({ report }) {
      const fc = report?.featureComparison || {}
      const matrix = fc.matrix || []
      const mineM = matrix.find(m => m.isMine) || { caps: {} }
      const comps = matrix.filter(m => !m.isMine)
      const caps = (fc.rows && fc.rows.length) ? fc.rows : Object.keys(mineM.caps || {})
      const myCaps = caps.filter(c => mineM.caps?.[c])
      const hasCount = c => comps.filter(x => x.caps?.[c]).length
      const unique = myCaps.filter(c => hasCount(c) === 0)            // 竞品都没有：真护城河
      const commodity = myCaps.filter(c => hasCount(c) >= Math.max(2, Math.ceil(comps.length / 2))) // 竞品大半有：通用功能
      const missing = caps.filter(c => !mineM.caps?.[c] && hasCount(c) > 0) // 竞品有我缺
      const breadth = caps.length ? myCaps.length / caps.length : 0
      const uniqueRatio = myCaps.length ? unique.length / myCaps.length : 0
      const compCount = comps.length
      const r = fc.radar
      const dims = r?.dimensions || []
      const mineR = (r?.series || []).find(s => s.isMine)?.values || []
      const rv = n => { const i = dims.indexOf(n); return i >= 0 ? (mineR[i] ?? 0) : null }
      const heat = rv('热度'), doc = rv('文档质量')
      const pc = v => Math.round(v * 100) + '%'
      const list = arr => arr.length ? arr.slice(0, 4).join('、') + (arr.length > 4 ? ' 等' : '') : '（无）'

      const insights = []
      if (unique.length === 0 && myCaps.length > 0) {
        insights.push({ level: 'warn', t: '❌ 没有护城河：' + myCaps.length + ' 项功能里，竞品几乎都有——你做的这些"能力"其实是行业标配，不构成差异。' })
      } else if (uniqueRatio < 0.3) {
        insights.push({ level: 'warn', t: '⚠️ 护城河很浅：真独家仅 ' + pc(uniqueRatio) + '（' + list(unique) + '），其余多是竞品也有的通用功能。' })
      } else {
        insights.push({ level: 'ok', t: '✅ 有真差异：独家功能 ' + list(unique) + '（占 ' + pc(uniqueRatio) + '）。' })
      }
      if (breadth >= 0.7 && uniqueRatio < 0.3) {
        insights.push({ level: 'critical', t: '🎯 核心矛盾：功能广度 ' + pc(breadth) + ' 却差异 ' + pc(uniqueRatio) + '——"什么都做了，但没一样是只有你有"，这是功能过剩陷阱。' })
      }
      if (compCount >= 5) insights.push({ level: 'warn', t: '🥊 赛道拥挤：' + compCount + ' 个同类竞品，纯堆功能无法突围，必须靠唯一性叙事。' })
      if (heat != null) insights.push({ level: heat < 0.3 ? 'warn' : 'ok', t: (heat < 0.3 ? '📉 热度偏冷：' : '📈 有热度：') + pc(heat) + '（相对同类；注意同类多为冷启动，相对值虚高的可能）。' })
      if (missing.length) insights.push({ level: 'info', t: '🧩 竞品有我缺：' + list(missing) + '——评估是否补齐，或反向强调"不做的取舍"。' })

      const advice = []
      if (unique.length === 0) advice.push({ p: 'P0', t: '先造 1 个竞品都没有的杀手锏（如"多 Agent 协同蓝图"或"异常采集自愈"），否则永远同质化。' })
      else advice.push({ p: 'P0', t: '把独家功能（' + list(unique) + '）做成首屏卖点——README、市场描述、宣传片只讲它们，通用功能不占版面。' })
      if (commodity.length) advice.push({ p: 'P1', t: '停止在通用功能（' + list(commodity) + '）上继续堆投入，竞品都有，投入不产生差异。' })
      if (heat != null && heat < 0.5) advice.push({ p: 'P1', t: '用两个插件的宣传片 + 官网作品展示做冷启动曝光，先冲真实安装而非 star。' })
      if (doc != null && doc < 0.9) advice.push({ p: 'P2', t: '补文档：README 首段一句话讲清"和别人的不同"，降低决策成本。' })
      if (compCount >= 5) advice.push({ p: 'P2', t: '盯"市场空白"页的细分机会，必要时从红海转向细分赛道。' })
      advice.push({ p: 'P3', t: '每月重扫竞品，验证独家功能仍独家、竞品是否跟进——护城河需要持续维护。' })

      const levelColor = { critical: C.rejected, warn: C.reviewing, ok: C.listed, info: sub }
      return h('div', { style: { border: '1px solid ' + border, borderRadius: '10px', padding: '14px', background: '#222', height: '100%' } },
        h('div', { style: { fontWeight: 700, fontSize: '13px', marginBottom: '8px' } }, '🔬 深度洞察'),
        h('div', { style: { fontSize: '11px', color: sub, marginBottom: '10px' } }, '基于 ' + myCaps.length + ' 项功能 × ' + compCount + ' 个竞品的逐项矩阵反推'),
        insights.map((x, i) => h('div', { key: i, style: { fontSize: '12px', padding: '4px 0', color: levelColor[x.level] || text, lineHeight: 1.5 } }, x.t)),
        h('div', { style: { fontWeight: 700, fontSize: '13px', margin: '12px 0 8px' } }, '🎯 战略建议'),
        advice.map((a, i) => h('div', { key: i, style: { fontSize: '12px', padding: '4px 0', color: text, lineHeight: 1.5, display: 'flex', gap: '6px' } },
          h('span', { style: { ...T.badge, background: a.p === 'P0' ? C.rejected + '22' : a.p === 'P1' ? C.reviewing + '22' : '#333', color: a.p === 'P0' ? C.rejected : a.p === 'P1' ? C.reviewing : sub, flexShrink: 0 } }, a.p),
          h('span', null, a.t))))
    }

    function MarketPage({ data, reload }) {
      const projects = data.projects || []
      const [pid, setPid] = useState(projects[0]?.id || '')
      const [report, setReport] = useState(null)
      const [busy, setBusy] = useState(false)
      const gaps = data.gaps || []
      useEffect(() => { if (pid) api('/project-steward/api/market/report?id=' + encodeURIComponent(pid)).then(j => setReport(j.report)).catch(() => {}) }, [pid])
      const scan = async () => { if (!pid) return; setBusy(true); try { await post('/project-steward/api/market/scan', { projectId: pid }); const j = await api('/project-steward/api/market/report?id=' + encodeURIComponent(pid)); setReport(j.report); await post('/project-steward/api/market/gaps', {}); await reload() } finally { setBusy(false) } }
      const vl = { 'worth-continuing': ['🟢 值得继续', C.listed], 'needs-differentiation': ['🟡 需差异化', C.reviewing], 'red-ocean-caution': ['🔴 红海慎入', C.rejected] }
      const scanGaps = async () => { setBusy(true); try { await post('/project-steward/api/market/gaps', {}); await reload() } finally { setBusy(false) } }
      return h('div', null,
        h(RankingPanel),
        h('div', { style: T.panel },
          h('div', { style: T.panelTitle }, '🔍 竞品扫描对比',
            h('select', { style: { ...T.select, marginLeft: 'auto' }, value: pid, onChange: e => setPid(e.target.value) }, projects.map(p => h('option', { key: p.id, value: p.id }, p.name))),
            h('span', { style: T.btn, onClick: scan }, busy ? '扫描中…' : '扫描对比竞品')),
          !report ? h('div', { style: { color: sub, fontSize: '12px', padding: '12px 0' } }, projects.length ? '选择商品后点「扫描对比竞品」，发现同类并研判比较优势。' : '请先纳管项目。') :
          h('div', null,
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' } },
              h('span', { style: { ...T.badge, fontSize: '14px', padding: '4px 12px', background: (vl[report.verdict]?.[1] || C.draft) + '22', color: vl[report.verdict]?.[1] || C.draft } }, vl[report.verdict]?.[0] || report.verdict),
              h('span', { style: { fontSize: '12px', color: sub } }, '对比 ' + (report.competitors?.length || 0) + ' 个同类竞品（npm / GitHub / 魔搭）'),
              h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, '生成于 ' + (report.generatedAt || '').slice(0, 16).replace('T', ' '))),
            h('div', { style: { fontSize: '12px', color: sub, marginBottom: '12px' } }, report.summary),
            (report.strengths?.length || report.weaknesses?.length) ? h('div', { style: { display: 'flex', gap: '16px', marginBottom: '12px', flexWrap: 'wrap' } },
              report.strengths?.length ? h('div', { style: { flex: 1, minWidth: '200px' } }, h('div', { style: { fontWeight: 600, color: C.listed, fontSize: '12px', marginBottom: '4px' } }, '✓ 优势'), report.strengths.map((s, i) => h('div', { key: i, style: { fontSize: '12px', padding: '2px 0' } }, '· ' + s))) : null,
              report.weaknesses?.length ? h('div', { style: { flex: 1, minWidth: '200px' } }, h('div', { style: { fontWeight: 600, color: C.rejected, fontSize: '12px', marginBottom: '4px' } }, '✗ 短板'), report.weaknesses.map((s, i) => h('div', { key: i, style: { fontSize: '12px', padding: '2px 0' } }, '· ' + s))) : null) : null,
            report.featureComparison?.radar ? h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(300px,1fr) minmax(280px,1fr)', gap: '16px', marginBottom: '16px', alignItems: 'stretch' } },
              h('div', null, h('div', { style: { fontWeight: 600, fontSize: '12px', marginBottom: '6px' } }, '🕸️ 多维对比雷达图（我的项目 vs 竞品）'), h(RadarChart, { radar: report.featureComparison.radar })),
              h(EvaluationPanel, { report })) : null,
            report.featureComparison?.matrix?.length ? h('div', { style: { marginBottom: '16px', overflowX: 'auto' } }, h('div', { style: { fontWeight: 600, fontSize: '12px', marginBottom: '6px' } }, '📋 功能逐项对比（✓ 具备 / — 未识别）'), h(FeatureMatrix, { fc: report.featureComparison })) : null,
            h('div', { style: { fontWeight: 600, fontSize: '12px', marginBottom: '6px' } }, '同类竞品（' + (report.competitors?.length || 0) + '）'),
            h('table', { style: T.table }, h('thead', null, h('tr', null, ['竞品', '来源', '⭐star', '⬇下载/fork', '最近更新', '链接'].map(x => h('th', { key: x, style: T.th }, x)))),
              h('tbody', null, (report.competitors || []).slice(0, 20).map(c => h('tr', { key: c.id },
                h('td', { style: { ...T.td, fontWeight: 600 } }, c.name),
                h('td', { style: { ...T.td, fontSize: '11px', color: sub } }, /modelscope\.cn/.test(c.url || '') ? '魔搭' : /github\.com/.test(c.url || '') ? 'GitHub' : 'npm'),
                h('td', { style: T.td }, c.stars == null ? '—' : c.stars),
                h('td', { style: T.td }, c.downloads == null ? '—' : c.downloads),
                h('td', { style: T.td }, (c.lastUpdate || '').slice(0, 10) || '—'),
                h('td', { style: T.td }, h('a', { href: c.url, target: '_blank', rel: 'noreferrer', style: { color: BRAND, fontSize: '11px' } }, '打开')))))))),
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '📊 市场空白机会', h('span', { style: { ...T.btnGhost, marginLeft: 'auto' }, onClick: scanGaps }, '刷新空白')),
          h(GapTable, { gaps })))
    }

    // ---- 渠道管理 ----
    function ChannelsPage({ data }) {
      const chs = data.channels || []
      return h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '🔌 发布渠道（' + chs.length + '）'),
        h('table', { style: T.table }, h('thead', null, h('tr', null, ['渠道', '类别', '状态', '适用类型', '只读保护'].map(x => h('th', { key: x, style: T.th }, x)))),
          h('tbody', null, chs.map(c => h('tr', { key: c.id }, h('td', { style: { ...T.td, fontWeight: 600 } }, c.name), h('td', { style: T.td }, c.category), h('td', { style: T.td }, h('span', { style: { ...T.badge, background: c.status === 'active' ? 'rgba(34,160,107,.12)' : layer2, color: c.status === 'active' ? C.listed : sub } }, c.status)), h('td', { style: T.td }, (c.appliesToTypes || []).join(', ') || '—'), h('td', { style: T.td }, c.readOnly ? '🔒 是' : '—'))))))
    }


    // ---- 商品详情抽屉 ----
    function DetailDrawer({ p, onClose, channels, onVersions }) {
      const [detail, setDetail] = useState(null)
      const [board, setBoard] = useState(null)
      useEffect(() => { api('/project-steward/api/project?id=' + encodeURIComponent(p.id)).then(setDetail).catch(() => {}) }, [p.id])
      const vl = { 'worth-continuing': '🟢 值得继续', 'needs-differentiation': '🟡 需差异化', 'red-ocean-caution': '🔴 红海慎入' }
      const chName = id => (channels || []).find(c => c.id === id)?.name || id
      const st = statusOf(p)
      return h(React.Fragment, null, h('div', { style: { ...T.overlay, justifyContent: 'flex-end' }, onClick: onClose }, h('div', { style: T.drawer, onClick: e => e.stopPropagation() },
        h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px' } }, h(Thumb, { p, size: 56 }), h('div', null, h('div', { style: { fontWeight: 700, fontSize: '16px' } }, p.name), h('div', { style: { fontSize: '12px', color: sub } }, (TYPE_META[p.type] || {}).label + ' · ' + ((p.lastRelease && p.lastRelease.version) || '未发布'))), onVersions ? h('span', { style: { ...T.btnGhost, marginLeft: 'auto' }, onClick: onVersions }, '🧬 版本') : null, h('span', { style: { ...T.btnGhost, ...(onVersions ? {} : { marginLeft: 'auto' }) }, onClick: () => setBoard({ projectId: p.id, projectName: p.name }) }, '💬 留言板'), h('span', { style: { ...T.btnGhost }, onClick: onClose }, '✕')),
        h('div', { style: { ...T.badge, background: (C[st] || C.draft) + '22', color: C[st] || C.draft, marginBottom: '16px' } }, STATUS_LABEL[st]),
        !detail ? h('div', { style: T.empty }, '加载中…') : h('div', null,
          h('div', { style: T.panelTitle }, '上架渠道'), detail.listings.length ? detail.listings.map(l => h('div', { key: l.id, style: { fontSize: '12px', padding: '4px 0' } }, chName(l.channelId) + ' · ' + (STATUS_LABEL[l.status] || l.status))) : h('div', { style: { fontSize: '12px', color: sub } }, '尚未上架'),
          h('div', { style: T.panelTitle }, '版本更新说明'),
          (detail.releases || []).length ? [...detail.releases].sort((a, b) => String(b.releasedAt || '').localeCompare(String(a.releasedAt || ''))).slice(0, 6).map(r => h('div', { key: r.id, style: { border: '1px solid ' + border, borderRadius: '8px', background: layer2, padding: '8px 10px', marginBottom: '8px' } },
            h('div', { style: { fontWeight: 700, fontSize: '12px', marginBottom: '4px' } }, 'v' + r.version + ' · ' + String(r.releasedAt || '').slice(0, 10)),
            h('div', { style: { fontSize: '11px', color: sub, whiteSpace: 'pre-wrap', lineHeight: 1.65 } }, (r.changelog || '（无版本说明）').slice(0, 700)))) : h('div', { style: { fontSize: '12px', color: sub } }, '暂无版本说明'),
          h('div', { style: T.panelTitle }, '发布记录（工作流）'), detail.runs.length ? detail.runs.map(r => h('div', { key: r.id, style: { fontSize: '12px', padding: '6px 0', borderBottom: '1px solid ' + border } },
            h('div', { style: { fontWeight: 600 } }, 'v' + r.version + ' · ' + r.status + (r.startedAt ? ' · ' + String(r.startedAt).slice(5, 16).replace('T', ' ') : '')),
            h('div', { style: { fontSize: '10.5px', color: sub, marginTop: '2px', lineHeight: 1.6 } }, (r.steps || []).map(s => s.name + ':' + s.status).join(' · ')))) : h('div', { style: { fontSize: '12px', color: sub } }, '暂无发布 run'),
          h('div', { style: T.panelTitle }, '竞品研判'), detail.marketReport ? h('div', null, h('div', { style: { fontWeight: 700 } }, vl[detail.marketReport.verdict] || detail.marketReport.verdict), h('div', { style: { fontSize: '12px', color: sub, marginTop: '4px' } }, detail.marketReport.summary)) : h('div', { style: { fontSize: '12px', color: sub } }, '尚未扫描竞品'),
          h('div', { style: T.panelTitle }, '最近事件'), detail.events.slice(0, 8).map(e => h('div', { key: e.id, style: { fontSize: '11px', padding: '3px 0', color: sub } }, e.kind + ' · ' + e.text))))), board ? h(CommentsBoard, { ...board, onClose: () => setBoard(null) }) : null)
    }

    // ---- 设置页 ----
    function SettingsPage({ data }) {
      const rows = [
        ['台账数据目录', 'E:\\项目管家\\data'],
        ['定时采集间隔', '60 分钟（R13）'],
        ['发布说明硬门禁', '✅ 启用（FR2.9：README+CHANGELOG 必备，缺失阻断发布）'],
        ['谨慎模式 confirmGates', '关闭（全自动 R8；G3/G4 仍需确认）'],
        ['常驻方式', 'conversation.view「店铺」页签（迷你条已移除 R25）'],
        ['生产实例保护', '阿里云货运险 readOnly（R6，禁止写操作）'],
        ['发布渠道数', (data.channels || []).length + ' 个'],
        ['纳管商品数', (data.projects || []).length + ' 件'],
      ]
      return h('div', null,
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '⚙️ 店铺设置'),
          h('table', { style: T.table }, h('tbody', null, rows.map(([k, v]) => h('tr', { key: k }, h('td', { style: { ...T.td, fontWeight: 600, width: '200px' } }, k), h('td', { style: T.td }, v)))))),
        h('div', { style: T.panel }, h('div', { style: T.panelTitle }, '🔒 危险动作确认（G3/G4）'),
          h('div', { style: { fontSize: '12px', color: sub } }, '下架（delisted）、归档、豁免阻断、渠道软删除等不可逆动作需显式确认并填写理由，任何配置不可关闭此闸门。')))
    }

    // ---- 通用确认浮层（G3/G4）----
    function ConfirmDialog({ title, detail, requireReason, onConfirm, onCancel }) {
      const [reason, setReason] = useState('')
      return h('div', { style: T.overlay, onClick: onCancel }, h('div', { style: { ...T.modal, width: '440px' }, onClick: e => e.stopPropagation() },
        h('div', { style: { fontWeight: 700, fontSize: '15px', color: C.rejected, marginBottom: '10px' } }, '⚠️ ' + title),
        h('div', { style: { fontSize: '12px', color: sub, marginBottom: '12px' } }, detail),
        requireReason ? h('input', { style: { ...T.input, width: '100%', boxSizing: 'border-box', marginBottom: '12px' }, placeholder: '必填理由（G4）', value: reason, onChange: e => setReason(e.target.value) }) : null,
        h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
          h('span', { style: T.btnGhost, onClick: onCancel }, '取消'),
          h('span', { style: { ...T.btn, background: C.rejected, opacity: requireReason && !reason.trim() ? 0.5 : 1 }, onClick: () => { if (!requireReason || reason.trim()) onConfirm(reason) } }, '确认执行'))))
    }


    // ---- 个人网站维护页（FR8，域名可配置）----
    function WebsitePage() {
      const [tab, setTab] = useState('showcase')
      const [sites, setSites] = useState([])
      const [show, setShow] = useState(null)
      const [busy, setBusy] = useState(false)
      const [url, setUrl] = useState('')
      const [msg, setMsg] = useState('')
      const load = () => api('/project-steward/api/website/list').then(j => setSites(j.websites || [])).catch(() => {})
      const loadShow = () => api('/project-steward/api/website/showcase').then(j => setShow(j.showcase)).catch(() => {})
      const sync = async () => { const w = sites[0]; if (!w) { setMsg('请先在维护监控页登记网站'); return } setBusy(true); setMsg(''); try { const j = await post('/project-steward/api/website/sync', { websiteId: w.id }); setMsg(j.ok ? (j.result.synced ? '已同步到网站：' + (j.result.log || []).join(' ') : '已生成（未配置自动部署）') : (j.error?.message || '同步失败')) } catch (e) { setMsg(String(e)) } finally { setBusy(false) } }
      useEffect(() => { load(); loadShow() }, [])
      const check = async () => { setBusy(true); setMsg(''); try { await post('/project-steward/api/website/check', {}); await load(); setMsg('检查完成') } catch (e) { setMsg(String(e)) } finally { setBusy(false) } }
      const add = async () => { if (!url.trim()) return; setBusy(true); try { const j = await post('/project-steward/api/website/add', { url: url.trim() }); if (j.ok) { setUrl(''); await load() } else setMsg(j.error?.message || '添加失败') } finally { setBusy(false) } }
      const certColor = d => d == null ? sub : d < 0 ? C.rejected : d <= 30 ? C.reviewing : C.listed
      const tabBar = h('div', { style: { display: 'flex', gap: '8px', marginBottom: '14px' } },
        [['showcase', '🎨 作品展示·宣传'], ['maint', '🛡️ 维护监控']].map(([k, label]) => h('span', { key: k, style: { ...T.btnGhost, ...(tab === k ? { background: BRAND_SOFT, color: BRAND, borderColor: BRAND, fontWeight: 700 } : {}) }, onClick: () => setTab(k) }, label)))
      const showcasePanel = h('div', { style: T.panel },
        h('div', { style: T.panelTitle }, '🎨 作品展示专栏（宣传）', h('span', { style: { ...T.btn, marginLeft: 'auto' }, onClick: sync }, busy ? '同步中…' : '⬆ 同步到网站'), h('span', { style: T.btnGhost, onClick: loadShow }, '⟳ 刷新')),
        h('div', { style: { fontSize: '11px', color: sub, marginBottom: '12px' } }, '个人网站第一专栏「作品展示」——自动从货架已上架公开商品生成，展示封面/简介/版本/下载/渠道。可同步到个人网站。'),
        !show || !show.items.length ? h('div', { style: T.empty }, '暂无已上架公开商品。先在货架上架商品。') :
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: '14px' } }, show.items.map(it => h('div', { key: it.id, style: { border: '1px solid ' + border, borderRadius: '10px', overflow: 'hidden', background: '#2a2a2a' } },
          (it.icon || it.cover) ? h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '14px', background: '#222', borderBottom: '1px solid ' + border } }, h('img', { src: it.icon || it.cover, alt: it.name, style: { height: '88px', width: '88px', objectFit: 'contain', borderRadius: '12px' } })) : null,
          h('div', { style: { padding: '12px' } },
            h('div', { style: { fontWeight: 700, fontSize: '14px', color: '#fff' } }, it.name, it.version ? h('span', { style: { fontSize: '11px', color: sub, fontWeight: 400 } }, ' v' + it.version) : null),
            h('div', { style: { fontSize: '12px', color: sub, margin: '6px 0', minHeight: '32px' } }, (it.description || '').slice(0, 60)),
            h('div', { style: { display: 'flex', gap: '12px', fontSize: '12px', color: sub } }, h('span', null, '⬇ ' + (it.metrics?.downloads ?? it.downloads ?? 0)), h('span', null, '👁 ' + (it.metrics?.views ?? 0)), h('span', null, '💬 ' + (it.metrics?.comments ?? 0)), h('span', null, it.channels.length + ' 渠道')),
            it.url ? h('a', { href: it.url, target: '_blank', rel: 'noreferrer', style: { color: BRAND, fontSize: '12px' } }, '查看项目 →') : null)))))
      const maintPanel = h('div', { style: T.panel },
        h('div', { style: T.panelTitle }, '🛡️ 网站维护监控', h('span', { style: { ...T.btn, marginLeft: 'auto' }, onClick: check }, busy ? '检查中…' : '检查证书/可用性')),
        h('div', { style: { fontSize: '11px', color: sub, marginBottom: '10px' } }, '监控 SSL 证书到期 + 网站可用性；到期前自动生成续期提醒。域名可配置——他人使用可替换为自己的网站。'),
        msg ? h('div', { style: { fontSize: '12px', color: sub, marginBottom: '8px' } }, msg) : null,
        sites.length === 0 ? h('div', { style: T.empty }, '尚未登记网站。下方输入你的网站 URL 添加。') :
        h('table', { style: T.table }, h('thead', null, h('tr', null, ['网站', '域名', 'SSL 证书', '剩余天数', 'HTTP', '响应', '状态'].map(x => h('th', { key: x, style: T.th }, x)))),
          h('tbody', null, sites.map(w => { const l = w.latest || {}; return h('tr', { key: w.id },
            h('td', { style: { ...T.td, fontWeight: 600 } }, w.name),
            h('td', { style: T.td }, h('a', { href: w.url, target: '_blank', rel: 'noreferrer', style: { color: BRAND } }, w.domain)),
            h('td', { style: T.td }, (l.certValidTo || '').slice(0, 10) || '—'),
            h('td', { style: { ...T.td, fontWeight: 800, color: certColor(l.certDaysLeft) } }, l.certDaysLeft ?? '—'),
            h('td', { style: T.td }, l.httpStatus || '—'),
            h('td', { style: T.td }, l.responseMs != null ? l.responseMs + 'ms' : '—'),
            h('td', { style: T.td }, l.ok ? h('span', { style: { color: C.listed } }, '✓ 正常') : h('span', { style: { color: C.rejected } }, (l.issues || []).join(',')))) }))),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '12px' } },
          h('input', { style: { ...T.search, flex: 1 }, placeholder: '添加网站 URL（如 https://example.com）', value: url, onChange: e => setUrl(e.target.value) }),
          h('span', { style: T.btnGhost, onClick: add }, '＋ 添加网站')))
      return h('div', null, tabBar, tab === 'showcase' ? showcasePanel : maintPanel)
    }

    // ---- 版本管理 / 跨版本回滚 ----
    function VersionPage({ data, reload, initialPid }) {
      const list = data.projects || []
      const [pid, setPid] = useState(initialPid || '')
      const [limit, setLimit] = useState(10)
      const [info, setInfo] = useState(null)
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const [pending, setPending] = useState(null)
      const [editing, setEditing] = useState(null)
      const [ai, setAi] = useState(null)
      const [aiOpen, setAiOpen] = useState(false)
      const load = async (projectId, lim) => {
        if (!projectId) { setInfo(null); return }
        try {
          const j = await api('/project-steward/api/versions?projectId=' + encodeURIComponent(projectId) + '&limit=' + (lim > 0 ? lim : 0))
          if (j.ok !== false) setInfo(j)
        } catch {}
      }
      useEffect(() => { if (!pid && list.length) setPid(list[0].id) }, [list])
      useEffect(() => { if (initialPid) setPid(initialPid) }, [initialPid])
      useEffect(() => { load(pid, limit) }, [pid, limit])
      const loadAi = async (projectId) => {
        if (!projectId) { setAi(null); return }
        try {
          const j = await api('/project-steward/api/ai-card?projectId=' + encodeURIComponent(projectId))
          setAi(j && j.result ? j.result : null)
        } catch {}
      }
      useEffect(() => { setAiOpen(false); loadAi(pid) }, [pid])
      const fill = async (version) => {
        try {
          const j = await post('/project-steward/api/versions/notes', { projectId: pid, version })
          if (j.ok) { await load(pid, limit); if (reload) await reload() }
          else setMsg('补全失败：' + (j.error?.message || '未知错误'))
        } catch (e) { setMsg('补全失败：' + String(e)) }
      }
      const doRollback = async (version, reason) => {
        setPending(null); setBusy(true); setMsg('')
        try {
          const j = await post('/project-steward/api/rollback', { projectId: pid, version, reason })
          if (j.ok) {
            const cs = (j.result && j.result.channels) || []
            setMsg('回滚' + (j.result.ok ? '完成' : '部分完成') + '：v' + (j.result.from || '?') + ' → v' + j.result.to + '\n' + cs.map(c => c.channel + '：' + (c.ok ? '✓ ' : '✗ ') + c.summary).join('\n'))
            await load(pid, limit)
            if (reload) await reload()
          } else setMsg('回滚失败：' + (j.error?.message || j.error || '未知错误'))
        } catch (e) { setMsg('回滚失败：' + String(e)) } finally { setBusy(false) }
      }
      return h('div', null,
        h('div', { style: T.panel },
          h('div', { style: T.panelTitle }, '🧬 版本管理与回滚', h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, '跨版本回滚：npm latest / GitHub Latest Release 切回所选版本')),
          h('div', { style: { border: '1px solid ' + border, borderRadius: '10px', padding: '8px 12px', marginBottom: '10px', background: layer2 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('span', { style: { fontWeight: 700, fontSize: '12px' } }, '🧠 AI 卡片（功能说明 · 写在项目介绍 README 里）'),
              ai && ai.ready && ai.includesCurrentVersion ? h('span', { style: { ...T.badge, background: 'rgba(34,160,107,.15)', color: C.listed } }, '已就绪 · 含 v' + ai.version) : h('span', { style: { ...T.badge, background: 'rgba(245,166,35,.15)', color: C.reviewing } }, '待完善'),
              h('span', { style: { ...T.btnGhost, marginLeft: 'auto', padding: '2px 10px' }, onClick: () => loadAi(pid) }, '🔄 检查')),
            !ai || !ai.card ? h('div', { style: { fontSize: '11px', color: sub, marginTop: '6px' } }, '尚未在 README 找到 AI 卡片；发布版本时 AI 会自动生成/更新（含全部功能 + 如何使用 + 当前版本号）。')
              : h('div', { style: { fontSize: '11px', color: sub, whiteSpace: 'pre-wrap', lineHeight: 1.6, marginTop: '6px', maxHeight: aiOpen ? '420px' : '84px', overflowY: 'auto' } }, ai.card),
            ai && ai.card ? h('span', { style: { ...T.btnGhost, padding: '2px 10px', marginTop: '6px', display: 'inline-block' }, onClick: () => setAiOpen(!aiOpen) }, aiOpen ? '收起' : '展开全部 / 检查内容') : null),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' } },
            h('select', { style: { ...T.select, minWidth: '220px' }, value: pid, onChange: e => setPid(e.target.value) }, list.map(p => h('option', { key: p.id, value: p.id }, p.name))),
            h('span', { style: { fontSize: '12px', color: sub } }, '展示：'),
            [5, 10, 0].map(n => h('span', { key: n, style: { ...T.btnGhost, padding: '3px 10px', ...(limit === n ? { borderColor: BRAND, color: BRAND } : {}) }, onClick: () => setLimit(n) }, n === 0 ? '全部' : '最近 ' + n + ' 个')),
            info ? h('span', { style: { fontSize: '11px', color: sub, marginLeft: 'auto' } }, '当前版本 v' + (info.currentVersion || '—') + ' · npm 最新 v' + (info.npmLatest || '—') + ' · 共 ' + info.total + ' 个版本') : null),
          h('div', { style: { fontSize: '11px', color: sub, marginBottom: '10px' } }, '版本记录来自 npm 与发布台账（不删除历史版本）；上方选择展示条数（视代码库 / npm 历史而定，可最近 5 个、10 个或全部）。回滚只把各渠道 latest 指回所选版本，不删除任何已发布版本。'),
          msg ? h('div', { style: { fontSize: '12px', color: sub, whiteSpace: 'pre-wrap', marginBottom: '10px', padding: '8px 10px', background: layer2, border: '1px solid ' + border, borderRadius: '8px' } }, msg) : null,
          !info ? h('div', { style: T.empty }, list.length ? '加载中…' : '请先纳管项目') :
          info.versions.length === 0 ? h('div', { style: T.empty }, '暂无版本记录') :
          info.versions.map(v => h('div', { key: v.version, style: { border: '1px solid ' + border, borderRadius: '10px', padding: '10px 12px', marginBottom: '8px', background: v.isCurrent ? BRAND_SOFT : 'transparent' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('span', { style: { fontWeight: 800, fontSize: '13px' } }, 'v' + v.version),
              h('span', { style: { fontSize: '11px', color: sub } }, String(v.date || '').slice(0, 10)),
              v.isCurrent ? h('span', { style: { ...T.badge, background: BRAND, color: '#fff' } }, '当前版本') : null,
              v.isLatest ? h('span', { style: { ...T.badge, background: 'rgba(34,160,107,.15)', color: C.listed } }, 'npm 最新') : null,
              (v.inLedger && !v.inNpm) ? h('span', { style: { ...T.badge, background: layer2, color: sub } }, '仅台账') : null,
              (!v.inLedger && v.inNpm) ? h('span', { style: { ...T.badge, background: layer2, color: sub } }, 'npm 已发布') : null,
              !v.notes ? h('span', { style: { ...T.badge, background: 'rgba(245,166,35,.15)', color: C.reviewing } }, '⚠ 无版本说明') : null,
              !v.notes ? h('span', { style: { ...T.btnGhost, marginLeft: 'auto', padding: '4px 10px', cursor: 'pointer' }, onClick: () => fill(v.version) }, '✨ 自动补全说明') : null,
              h('span', { style: { ...T.btnGhost, ...(v.notes ? { marginLeft: 'auto' } : {}), padding: '4px 10px', cursor: 'pointer' }, onClick: () => setEditing({ version: v.version, notes: v.notes || '' }) }, '✏️ 编辑说明'),
              v.isCurrent ? null : h('span', { style: { ...T.btnGhost, padding: '4px 12px', cursor: 'pointer' }, onClick: () => setPending(v.version) }, '↩ 回滚到此版本')),
            v.notes ? h('div', { style: { fontSize: '11px', color: sub, whiteSpace: 'pre-wrap', lineHeight: 1.65, marginTop: '6px', maxHeight: '150px', overflowY: 'auto' } }, v.notes) : h('div', { style: { fontSize: '11px', color: sub, marginTop: '6px' } }, '⚠ 无版本说明（发布时未写）—— 可点「✨ 自动补全说明」从 GitHub Release / 提交记录生成；回滚前请谨慎确认。')))),
        pending ? h(ConfirmDialog, { title: '回滚到 v' + pending, detail: '把各渠道 latest 切回 v' + pending + '（npm dist-tag latest / GitHub Latest Release；DSH市场跟随 npm）。不会删除任何已发布版本。' + ((info && info.versions.find(v => v.version === pending && !v.notes)) ? ' ⚠ 该版本没有版本说明，回滚前请确认内容。' : ''), requireReason: true, onCancel: () => setPending(null), onConfirm: reason => doRollback(pending, reason) }) : null,
        editing ? h('div', { style: { ...T.overlay, zIndex: 1100 }, onClick: () => setEditing(null) }, h('div', { style: { ...T.modal, width: '560px' }, onClick: e => e.stopPropagation() },
          h('div', { style: { fontWeight: 700, fontSize: '15px', marginBottom: '8px' } }, '✏️ 编辑 v' + editing.version + ' 版本说明'),
          h('textarea', { style: { width: '100%', boxSizing: 'border-box', minHeight: '200px', background: layer, color: text, border: '1px solid ' + border, borderRadius: '8px', padding: '8px 10px', fontSize: '12px', fontFamily: 'inherit' }, value: editing.notes, onChange: e => setEditing({ ...editing, notes: e.target.value }) }),
          h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '10px' } },
            h('span', { style: T.btnGhost, onClick: () => setEditing(null) }, '取消'),
            h('span', { style: { ...T.btn, opacity: editing.notes.trim() ? 1 : 0.5 }, onClick: async () => {
              if (!editing.notes.trim()) return
              try {
                const j = await post('/project-steward/api/versions/notes', { projectId: pid, version: editing.version, notes: editing.notes })
                if (j.ok) { setEditing(null); await load(pid, limit); if (reload) await reload() }
                else setMsg('保存失败：' + (j.error?.message || '未知错误'))
              } catch (e) { setMsg('保存失败：' + String(e)) }
            } }, '保存')))) : null)
    }

    // ---- 主页面 ----
    function DeployDialog({ projects, onClose, onDone }) {
      const regList = projects || []
      const [roots, setRoots] = useState(() => { try { return localStorage.getItem('steward-deploy-roots') || 'E:\\' } catch { return 'E:\\' } })
      const [account, setAccount] = useState('chendb888')
      const [localCands, setLocalCands] = useState(null)
      const [remoteCands, setRemoteCands] = useState(null)
      const [scanning, setScanning] = useState(false)
      const [scanMsg, setScanMsg] = useState('')
      const [selected, setSelected] = useState(() => { const m = {}; for (const p of (projects || [])) m['p:' + p.id] = true; return m })
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState('')
      const lkey = c => 'local:' + c.rootPath
      const rkey = c => 'remote:' + c.source + ':' + c.name
      const toggle = (k, v) => setSelected(s => ({ ...s, [k]: v }))
      const scanAll = async () => {
        setScanning(true); setScanMsg('')
        try {
          const rs = roots.split(/[;,]/).map(s => s.trim()).filter(Boolean)
          if (rs.length) { try { localStorage.setItem('steward-deploy-roots', roots) } catch {} }
          const [lj, rj] = await Promise.all([
            rs.length ? post('/project-steward/api/scan', { roots: rs }).catch(() => ({})) : Promise.resolve({ ok: true, candidates: [] }),
            account.trim() ? post('/project-steward/api/channel/scan', { account: account.trim(), roots: rs }).catch(() => ({})) : Promise.resolve({ ok: true, candidates: [] }),
          ])
          const lc = Array.isArray(lj.candidates) ? lj.candidates : []
          const rc = Array.isArray(rj.candidates) ? rj.candidates : []
          setLocalCands(lc); setRemoteCands(rc)
          const parts = []
          parts.push(lj.ok === false ? '本地扫描失败：' + (lj.error?.message || '') : '本地发现 ' + lc.length + ' 个')
          parts.push(rj.ok === false ? '远程扫描失败：' + (rj.error?.message || '') : '远程发现 ' + rc.length + ' 个')
          setScanMsg('扫描完成：' + parts.join('；'))
        } finally { setScanning(false) }
      }
      useEffect(() => { scanAll() }, [])
      const chosen = Object.keys(selected).filter(k => selected[k])
      const resolveIds = async () => {
        const ids = []
        const errs = []
        for (const k of chosen) {
          if (k.startsWith('p:')) { ids.push(k.slice(2)); continue }
          if (k.startsWith('local:')) {
            const c = (localCands || []).find(x => lkey(x) === k)
            if (!c) continue
            const dup = regList.find(p => p.rootPath && p.rootPath.toLowerCase().replace(/[\\/]+$/, '') === c.rootPath.toLowerCase().replace(/[\\/]+$/, ''))
            if (dup) { ids.push(dup.id); continue }
            try {
              const r = await post('/project-steward/api/register', { name: c.name, rootPath: c.rootPath, type: c.suggestedType })
              if (r.ok) ids.push(r.project.id); else errs.push(c.name + '：' + (r.error?.message || '纳管失败'))
            } catch (e) { errs.push(c.name + '：' + String(e)) }
            continue
          }
          if (k.startsWith('remote:')) {
            const c = (remoteCands || []).find(x => rkey(x) === k)
            if (!c) continue
            try {
              const r = await post('/project-steward/api/channel/import', { candidate: c })
              if (r.ok && r.result && r.result.project) ids.push(r.result.project.id)
              else errs.push(c.name + '：' + (r.error?.message || '导入失败'))
            } catch (e) { errs.push(c.name + '：' + String(e)) }
          }
        }
        return { ids: [...new Set(ids)], errs }
      }
      const registerOnly = async () => {
        if (!chosen.length) { setMsg('请先勾选至少一个项目'); return }
        setBusy(true); setMsg('')
        try {
          const { ids, errs } = await resolveIds()
          setMsg((ids.length ? '已纳管/导入 ' + ids.length + ' 个项目。' : '没有可纳管的项目。') + (errs.length ? '\n⚠ ' + errs.join('\n') : ''))
          await onDone()
        } catch (e) { setMsg('操作失败：' + String(e)) } finally { setBusy(false) }
      }
      const deploy = async () => {
        if (!chosen.length) { setMsg('请先勾选至少一个项目'); return }
        setBusy(true); setMsg('')
        try {
          const { ids: uniq, errs } = await resolveIds()
          if (!uniq.length) { setMsg('没有可部署的项目。' + (errs.length ? '\n' + errs.join('\n') : '')); return }
          const j = await post('/project-steward/api/deploy-all', { projectIds: uniq })
          if (j.ok) {
            const rs = (j.result && j.result.results) || []
            const lines = rs.map(r => r.name + ' v' + (r.version || '') + '：' + (r.error || (r.channels || []).map(c => c.channel + '=' + c.status).join(' ')) + (r.changelog ? '\n  版本说明：' + String(r.changelog).replace(/\s+/g, ' ').slice(0, 150) : ''))
            setMsg('部署完成（' + rs.length + ' 个项目）\n' + lines.join('\n') + (errs.length ? '\n⚠ ' + errs.join('\n') : ''))
            await onDone()
          } else setMsg('部署失败：' + (j.error?.message || j.error || '未知错误') + (errs.length ? '\n' + errs.join('\n') : ''))
        } catch (e) { setMsg('部署失败：' + String(e)) } finally { setBusy(false) }
      }
      const rowStyle = { display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 4px', borderBottom: '1px solid ' + border, fontSize: '12px', cursor: 'pointer' }
      const secTitle = { fontSize: '11px', color: sub, padding: '8px 4px 4px', fontWeight: 600 }
      const badge = (t, color) => h('span', { style: { ...T.badge, background: layer2, color: color || sub, whiteSpace: 'nowrap' } }, t)
      return h('div', { style: T.overlay, onClick: onClose }, h('div', { style: { ...T.modal, width: '680px' }, onClick: e => e.stopPropagation() },
        h('div', { style: { fontWeight: 700, fontSize: '16px', marginBottom: '4px' } }, '🚀 一键部署全市场'),
        h('div', { style: { fontSize: '12px', color: sub, marginBottom: '12px' } }, '第 1 步扫描本地代码与远程仓库（npm / GitHub）→ 第 2 步勾选项目 → 第 3 步一键部署到全部渠道（npm / npmmirror / GitHub / DSH 市场）。'),
        h('div', { style: { fontSize: '12px', fontWeight: 700, marginBottom: '6px' } }, '第 1 步 · 扫描本地代码和远程仓库'),
        h('div', { style: { display: 'flex', gap: '8px', marginBottom: '6px', flexWrap: 'wrap', alignItems: 'center' } },
          h('input', { style: { ...T.input, flex: '1 1 180px' }, value: roots, onChange: e => setRoots(e.target.value), placeholder: '本地目录（多个用逗号分隔，如 E:\\,F:\\项目）' }),
          h('input', { style: { ...T.input, width: '110px' }, value: account, onChange: e => setAccount(e.target.value), placeholder: 'npm/GitHub 账号' }),
          h('span', { style: { ...T.btnGhost, opacity: scanning ? 0.6 : 1 }, onClick: scanning ? undefined : scanAll }, scanning ? '扫描中…' : '扫描本地 + 远程')),
        scanMsg ? h('div', { style: { fontSize: '11px', color: sub, marginBottom: '10px' } }, scanMsg) : null,
        h('div', { style: { fontSize: '12px', fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center' } }, '第 2 步 · 勾选要部署的项目（已选 ' + chosen.length + '）',
          h('span', { style: { ...T.btnGhost, padding: '2px 8px', marginLeft: 'auto' }, onClick: () => setSelected(s => { const m = { ...s }; for (const k of Object.keys(m)) m[k] = false; return m }) }, '清空勾选')),
        h('div', { style: { maxHeight: '42vh', overflowY: 'auto', border: '1px solid ' + border, borderRadius: '8px', padding: '2px 8px 6px' } },
          h('div', { style: secTitle }, '本地代码候选' + (localCands === null ? '（扫描中…）' : '（' + localCands.length + '）')),
          (localCands || []).length === 0 ? h('div', { style: { fontSize: '12px', color: sub, padding: '4px' } }, localCands === null ? '扫描中…' : '未发现本地候选（检查目录是否正确）') :
            (localCands || []).map(c => h('label', { key: lkey(c), style: rowStyle },
              h('input', { type: 'checkbox', checked: !!selected[lkey(c)], onChange: e => toggle(lkey(c), e.target.checked) }),
              h('span', { style: { fontWeight: 600, whiteSpace: 'nowrap' } }, c.name),
              h('span', { style: { fontSize: '10px', color: sub, marginLeft: 'auto', maxWidth: '48%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: c.rootPath }, c.rootPath),
              c.alreadyRegistered ? badge('已纳管', BRAND) : badge(c.suggestedType || 'project'))),
          h('div', { style: secTitle }, '远程仓库候选（npm / GitHub 账号：' + (account || '—') + '）' + (remoteCands === null ? '（扫描中…）' : '（' + remoteCands.length + '）')),
          (remoteCands || []).length === 0 ? h('div', { style: { fontSize: '12px', color: sub, padding: '4px' } }, remoteCands === null ? '扫描中…' : '未发现远程候选') :
            (remoteCands || []).map(c => h('label', { key: rkey(c), style: rowStyle },
              h('input', { type: 'checkbox', checked: !!selected[rkey(c)], onChange: e => toggle(rkey(c), e.target.checked) }),
              h('span', { style: { fontWeight: 600, whiteSpace: 'nowrap' } }, c.name),
              c.version ? h('span', { style: { fontSize: '10px', color: sub } }, 'v' + c.version) : null,
              h('span', { style: { fontSize: '10px', color: sub, marginLeft: 'auto', maxWidth: '38%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: c.url }, c.url),
              badge(c.source === 'npm' ? 'npm' : 'GitHub', c.source === 'npm' ? '#3b6ef6' : C.listed),
              c.alreadyRegistered ? badge('已纳管', BRAND) : null)),
          h('div', { style: secTitle }, '已纳管项目（' + regList.length + '）'),
          regList.map(p => h('label', { key: 'p:' + p.id, style: rowStyle },
            h('input', { type: 'checkbox', checked: !!selected['p:' + p.id], onChange: e => toggle('p:' + p.id, e.target.checked) }),
            h('span', { style: { fontWeight: 600, whiteSpace: 'nowrap' } }, p.name),
            h('span', { style: { fontSize: '10px', color: sub, marginLeft: 'auto' } }, (p.lastRelease && ('v' + p.lastRelease.version)) || '未发布'),
            badge((p.channels || []).length + ' 渠道')))),
        msg ? h('div', { style: { fontSize: '12px', color: sub, marginTop: '10px', whiteSpace: 'pre-wrap', maxHeight: '18vh', overflowY: 'auto' } }, msg) : null,
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '16px', justifyContent: 'flex-end' } },
          h('span', { style: T.btnGhost, onClick: onClose }, '关闭'),
          h('span', { style: { ...T.btnGhost, opacity: busy ? 0.6 : 1 }, onClick: busy ? undefined : registerOnly }, '仅纳管/导入所选'),
          h('span', { style: { ...T.btn, opacity: busy ? 0.6 : 1 }, onClick: busy ? undefined : deploy }, busy ? '部署中…' : '🚀 部署选中项目（' + chosen.length + '）'))))
    }

    function ShelfPage() {
      const { data, reload, trendStatus } = useData()
      const [page, setPage] = useState('dashboard')
      const [open, setOpen] = useState(null)
      const [deployOpen, setDeployOpen] = useState(false)
      const [versionPid, setVersionPid] = useState('')
      const [search, setSearch] = useState('')
      const [collectBusy, setCollectBusy] = useState(false)
      const refreshCollect = async () => { setCollectBusy(true); try { await post('/project-steward/api/collect', {}); await reload() } finally { setCollectBusy(false) } }
      const NAV = [['dashboard', '🏬', '店铺概况'], ['products', '🛒', '商品货架'], ['versions', '🧬', '版本管理'], ['market', '📊', '市场情报'], ['website', '🌐', '个人网站'], ['channels', '🔌', '发布渠道'], ['settings', '⚙️', '设置']]
      const titles = { dashboard: '店铺概况', products: '商品货架', versions: '版本管理', market: '市场情报', website: '个人网站', channels: '发布渠道', settings: '设置' }
      // The store already renders Chinese copy. Browser translation can replace React's text nodes before metrics arrive.
      return h('div', { style: T.app, lang: 'zh-CN', translate: 'no', className: 'notranslate' },
        h('div', { style: T.side },
          h('div', { style: T.shop }, h('div', { style: T.shopAvatar }, '🏪'), h('div', null, h('div', { style: { fontWeight: 700, fontSize: '14px' } }, '我的店铺'), h('div', { style: { fontSize: '11px', color: sub } }, '项目管家'))),
          NAV.map(([k, icon, label]) => h('div', { key: k, style: { ...T.navItem, ...(page === k ? { background: BRAND_SOFT, color: BRAND, fontWeight: 700 } : {}) }, onClick: () => setPage(k) }, h('span', null, icon), label)),
          h('div', { style: { ...T.navItem, marginTop: 'auto', color: sub }, onClick: reload }, '⟳ 刷新数据')),
        h('div', { style: T.body },
          h('div', { style: T.header }, h('span', { style: T.hTitle }, titles[page]), h('input', { style: T.search, placeholder: '搜索项目（中/英文名、说明、标签）…', value: search, onChange: e => { setSearch(e.target.value); if (e.target.value && page !== 'products') setPage('products') } }), h('span', { style: { ...T.btn, marginLeft: 'auto' }, onClick: () => setDeployOpen(true), title: '扫描本地代码与远程仓库 → 选择项目 → 一键部署到全部渠道并刷新数据' }, '🚀 一键部署全市场'), h('span', { style: T.btnGhost, onClick: refreshCollect }, collectBusy ? '采集中…' : '⟳ 刷新运营数据')),
          h('div', { style: T.content },
            page === 'dashboard' ? h(Dashboard, { data, trendStatus, reload, goShelf: () => setPage('products'), goVersions: (pid) => { if (pid) setVersionPid(pid); setPage('versions') } }) :
            page === 'products' ? h(ProductsPage, { data, onOpen: setOpen, query: search }) :
            page === 'versions' ? h(VersionPage, { data, reload, initialPid: versionPid }) :
            page === 'market' ? h(MarketPage, { data, reload }) :
            page === 'website' ? h(WebsitePage) :
            page === 'settings' ? h(SettingsPage, { data }) : h(ChannelsPage, { data }))),
        open ? h(DetailDrawer, { p: open, onClose: () => setOpen(null), channels: data.channels, onVersions: () => { setOpen(null); setPage('versions') } }) : null,
        deployOpen ? h(DeployDialog, { projects: data.projects || [], onClose: () => setDeployOpen(false), onDone: reload }) : null)
    }

    function MiniBar({ ctx }) {
      const [sum, setSum] = useState(null), [ov, setOv] = useState(null)
      useEffect(() => { const load = async () => { try { setSum(await api('/project-steward/api/summary')); setOv(await api('/project-steward/api/overview')) } catch {} }; load(); const id = setInterval(load, 60000); return () => clearInterval(id) }, [])
      const t = sum?.totals || {}, anomalies = (ov?.anomalies || []).length
      const go = () => { try { ctx.layout.selectPanel('steward') } catch {} }
      return h('div', { style: T.mini, onClick: go, title: '点击打开项目管家店铺' },
        h('span', { style: { color: BRAND, fontWeight: 700 } }, '🏪 我的店铺'),
        h('span', null, '在售'), h('span', { style: T.miniNum }, ov?.counts?.listed ?? 0),
        h('span', null, '⬇'), h('span', { style: T.miniNum }, fmt(t.downloads)),
        h('span', null, '👁'), h('span', { style: T.miniNum }, fmt(t.views)),
        h('span', null, '💬'), h('span', { style: T.miniNum }, fmt(t.comments)),
        h('span', null, '💰'), h('span', { style: { ...T.miniNum, color: BRAND } }, money(t.revenue)),
        anomalies ? h('span', { style: { color: C.rejected, fontWeight: 800 } }, '⚠️' + anomalies) : null,
        h('span', { style: { marginLeft: 'auto', color: BRAND } }, '进入店铺 →'))
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        // 常驻方式与看板插件一致：注册 conversation.view 视图页签（不再用 input.dock 迷你条）
        ctx.slots.inject('conversation.view', () => ctx.slots.register({ name: 'conversation.view', id: 'steward-shelf', order: 0, label: () => '店铺' }, ShelfPage))
      },
    }
  },
})
