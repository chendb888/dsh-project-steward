// M13 · 采集适配器（07 M13）。可注入 fetch 以便测试（不真实联网）。
// 接口：{ channelCategory, fetch(listings, credRef?, io?) => { metrics, comments[], payments[] } }
import { spawnSync } from 'node:child_process'
const defaultFetch = (...a) => globalThis.fetch(...a)
let _marketIdx = { at: 0, list: null }
let _ghToken = null
function ghToken() {
  if (_ghToken !== null) return _ghToken
  try { const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 10000 }); _ghToken = r.status === 0 ? (r.stdout || '').trim() : '' } catch { _ghToken = '' }
  return _ghToken
}

export const adapters = {
  'npm-registry': {
    channelCategory: 'npm-registry',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const metrics = {}
      const fmt = d => d.toISOString().slice(0, 10)
      const end = new Date(); end.setUTCDate(end.getUTCDate() - 1)
      const start = new Date(end); start.setUTCDate(start.getUTCDate() - 29)
      for (const l of listings) {
        const pkg = l.pkgName || l.name
        if (!pkg) continue
        try {
          // 下载量=安装量（npm install / dsh plugin add 命令行安装都算，R46）；逐日取昨日新增
          // npm 每日统计滚动更新期间可能短暂返回全 0；重试；仍为 0 则不写入指标（避免把当天覆盖成 0）
          const retryDelay = io.npmRetryDelayMs ?? 5000
          let raw = 0, downloadsYesterday = 0, downloadsLastDayMs = 0, ok = false
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              const r = await f(`https://api.npmjs.org/downloads/range/${fmt(start)}:${fmt(end)}/${encodeURIComponent(pkg)}`)
              const j = await r.json()
              const days = j.downloads || []
              raw = days.reduce((a, d) => a + (d.downloads || 0), 0)
              downloadsYesterday = 0
              downloadsLastDayMs = 0
              // npm 下载数据有约 1 天延迟：昨日取官方 last-day 报告日；滚动更新期间 last-day 可能瞬时返回 0，
              // 此时用范围接口同一天的值校正，仍为 0 则取范围里最近一个有数据的日期（避免把昨日清零）
              let yVal = null, yEnd = ''
              try {
                const r2 = await f(`https://api.npmjs.org/downloads/point/last-day/${encodeURIComponent(pkg)}`)
                const j2 = await r2.json()
                if (Number.isFinite(j2?.downloads)) { yVal = j2.downloads; yEnd = j2.end || '' }
              } catch {}
              if (yVal !== null) {
                const endDay = yEnd ? days.find(d => d.day === yEnd) : null
                const rangeVal = endDay ? (endDay.downloads || 0) : 0
                if (yVal > 0) {
                  downloadsYesterday = yVal
                  downloadsLastDayMs = yEnd ? (Date.parse(yEnd + 'T00:00:00Z') || 0) : 0
                } else if (rangeVal > 0) {
                  downloadsYesterday = rangeVal
                  downloadsLastDayMs = Date.parse(endDay.day + 'T00:00:00Z') || 0
                } else {
                  const nz = [...days].reverse().find(d => (d.downloads || 0) > 0)
                  if (nz) {
                    downloadsYesterday = nz.downloads
                    downloadsLastDayMs = Date.parse(nz.day + 'T00:00:00Z') || 0
                  } else {
                    downloadsYesterday = 0
                    downloadsLastDayMs = yEnd ? (Date.parse(yEnd + 'T00:00:00Z') || 0) : 0
                  }
                }
              } else {
                const nz = [...days].reverse().find(d => (d.downloads || 0) > 0)
                downloadsYesterday = nz ? nz.downloads : 0
                downloadsLastDayMs = nz ? (Date.parse(nz.day + 'T00:00:00Z') || 0) : 0
              }
              if (raw > 0 || downloadsYesterday > 0) { ok = true; break }
            } catch {}
            if (attempt < 3) await new Promise(res => setTimeout(res, retryDelay))
          }
          metrics[l.id] = ok ? { downloads: raw, downloadsRaw: raw, downloadsYesterday, downloadsLastDayMs } : {}
        } catch { metrics[l.id] = {} }
      }
      return { metrics, comments: [], payments: [] }
    },
  },
  'source-repo': {
    channelCategory: 'source-repo',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const token = credRef?.token || (io.noGh ? '' : ghToken())
      const auth = token ? { Authorization: `Bearer ${token}` } : {}
      const metrics = {}
      const comments = []
      for (const l of listings) {
        const repo = l.repo
        if (!repo) continue
        const m = { stars: 0, forks: 0, watchers: 0, issues: 0, views: 0, viewUniques: 0, clones: 0, cloneUniques: 0, comments: 0 }
        try {
          const r = await f(`https://api.github.com/repos/${repo}`, { headers: auth })
          const j = await r.json()
          m.stars = j.stargazers_count || 0; m.forks = j.forks_count || 0; m.watchers = j.subscribers_count || 0; m.issues = j.open_issues_count || 0
        } catch {}
        // 浏览量（页面访问，与下载分开）+ 克隆量，需鉴权 traffic API；含昨日增量
        if (token) {
          const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
          try { const v = await (await f(`https://api.github.com/repos/${repo}/traffic/views`, { headers: auth })).json(); m.views = v.count || 0; m.viewUniques = v.uniques || 0; m.viewsYesterday = (v.views || []).find(d => (d.timestamp || '').slice(0, 10) === yday)?.count || 0 } catch {}
          try { const c = await (await f(`https://api.github.com/repos/${repo}/traffic/clones`, { headers: auth })).json(); m.clones = c.count || 0; m.cloneUniques = c.uniques || 0; m.clonesYesterday = (c.clones || []).find(d => (d.timestamp || '').slice(0, 10) === yday)?.count || 0 } catch {}
        }
        // 留言/反馈：GitHub issue（排除 PR）+ issue 评论 + 讨论，映射到对应上架记录
        try {
          const issues = await (await f(`https://api.github.com/repos/${repo}/issues?state=all&per_page=100&sort=created&direction=desc`, { headers: auth })).json()
          const real = Array.isArray(issues) ? issues.filter(x => !x.pull_request) : []
          for (const it of real) {
            comments.push({ id: `gh-issue-${repo}-${it.number}`, listingId: l.id, text: `[#${it.number}] ${it.title} — @${it.user?.login || '?'} ${it.html_url || ''}`.trim(), author: it.user?.login || '', url: it.html_url || '', createdAt: it.created_at || '' })
          }
          m.comments = real.length
        } catch {}
        try {
          const ics = await (await f(`https://api.github.com/repos/${repo}/issues/comments?per_page=100&sort=created&direction=desc`, { headers: auth })).json()
          if (Array.isArray(ics)) {
            for (const c of ics) {
              const body = (c.body || '').replace(/\s+/g, ' ').slice(0, 120)
              comments.push({ id: `gh-ic-${c.id}`, listingId: l.id, text: `评论 @${c.user?.login || '?'}: ${body} ${c.html_url || ''}`.trim(), author: c.user?.login || '', url: c.html_url || '', createdAt: c.created_at || '' })
            }
            m.comments += ics.length
          }
        } catch {}
        // 讨论（Discussions）：GraphQL + 鉴权，计入留言
        if (token && repo.includes('/')) {
          const [owner, name] = repo.split('/')
          try {
            const q = 'query($o:String!,$n:String!){repository(owner:$o,name:$n){discussions(first:50,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number title url createdAt author{login}}}}}'
            const dr = await f('https://api.github.com/graphql', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, variables: { o: owner, n: name } }) })
            const dj = await dr.json()
            const ds = dj.data?.repository?.discussions?.nodes || []
            for (const d of ds) comments.push({ id: `gh-disc-${repo}-${d.number}`, listingId: l.id, text: `[讨论#${d.number}] ${d.title} — @${d.author?.login || '?'} ${d.url || ''}`.trim(), author: d.author?.login || '', url: d.url || '', createdAt: d.createdAt || '' })
            m.comments += ds.length
          } catch {}
        }
        metrics[l.id] = m
      }
      return { metrics, comments, payments: [] }
    },
  },
  'plugin-market': {
    channelCategory: 'plugin-market',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const injected = typeof io.fetch === 'function'
      const metrics = {}
      // 市场索引缓存 6h（大文件，避免每次采集重复下载）
      let list = (!injected && _marketIdx.list && Date.now() - _marketIdx.at < 6 * 3600e3) ? _marketIdx.list : null
      if (!list) {
        // 官方市场索引 22MB，偶发超时/网络失败：重试 3 次；仍失败时用过期缓存，无缓存则跳过写入（不能用 0 覆盖已有真实数据）
        let lastErr = null
        for (let attempt = 0; attempt < 3 && !list; attempt++) {
          try {
            const r = await f('https://awesome-dsh-plugin.com/plugins.json')
            if (r && r.ok === false) throw new Error('HTTP ' + r.status)
            const j = await r.json()
            const idx = j.plugins || j
            const arr = Array.isArray(idx) ? idx : Object.values(idx || {})
            if (!arr.length) throw new Error('市场索引为空')
            list = arr
            if (!injected) _marketIdx = { at: Date.now(), list }
          } catch (e) {
            lastErr = e
            if (attempt < 2) await new Promise(res => setTimeout(res, io.marketRetryDelayMs ?? 4000))
          }
        }
        if (!list) {
          if (injected) return { metrics: {}, comments: [], payments: [] }
          list = _marketIdx.list || null
          if (!list) return { metrics: {}, comments: [], payments: [] }
        }
      }
      for (const l of listings) {
        const pkg = l.pkgName || l.name || ''
        const short = pkg.split('/').pop()
        if (!short) { metrics[l.id] = { downloads: 0, stars: 0, marketDownloads: 0 }; continue }
        const e = list.find(x => x.npm === pkg || (x.name || '').includes(short))
        // 索引里找不到该项目（或官方暂无统计）时不写 0，保留上一次有效数据
        if (!e) continue
        // DSH 市场：按用户要求作为独立渠道统计 —— 官方市场的统计快照写入 downloads 并计入下载合计
        const dayMs = (d, withTime) => { try { return d ? (withTime ? Date.parse(d) : Date.parse(String(d).slice(0, 10) + 'T00:00:00Z')) || 0 : 0 } catch { return 0 } }
        const md = e?.downloads || 0
        metrics[l.id] = {
          downloads: md, stars: e?.stars || 0,
          marketDownloads: md,
          marketDownloadsNpm: e?.downloadsNpm || 0,
          marketDownloadsNpmmirror: e?.downloadsNpmmirror || 0,
          marketCheckedAtMs: dayMs(e?.downloadsCheckedAt, true),
          marketSinceMs: dayMs(e?.downloadsStart, false),
          marketUntilMs: dayMs(e?.downloadsEnd, false),
        }
      }
      return { metrics, comments: [], payments: [] }
    },
  },
  'game-store': {
    channelCategory: 'game-store',
    async fetch(listings, credRef, io = {}) {
      // itch/Steam 占位：v1 返回空指标（需 butler/Steamworks 凭据接入）
      const metrics = {}
      for (const l of listings) metrics[l.id] = {}
      return { metrics, comments: [], payments: [] }
    },
  },
  'mirror': {
    channelCategory: 'mirror',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const metrics = {}
      for (const l of listings) {
        const pkg = l.pkgName || l.name
        if (!pkg) continue
        try {
          // npmmirror 下载量必须走 downloads API；registry 包元数据里没有 downloads 字段
          const r = await f(`https://registry.npmmirror.com/downloads/point/last-month/${encodeURIComponent(pkg)}`)
          const j = await r.json()
          // 昨日下载：npmmirror 同样提供 last-day 接口（与 npm 同口径，约 1 天延迟）
          let downloadsYesterday = 0, downloadsLastDayMs = 0
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const r2 = await f(`https://registry.npmmirror.com/downloads/point/last-day/${encodeURIComponent(pkg)}`)
              const j2 = await r2.json()
              if (Number.isFinite(j2?.downloads)) {
                downloadsYesterday = j2.downloads
                if (j2.end) downloadsLastDayMs = Date.parse(j2.end + 'T00:00:00Z') || 0
                if (downloadsYesterday > 0) break
              }
            } catch {}
            if (attempt < 2) await new Promise(res => setTimeout(res, io.npmRetryDelayMs ?? 5000))
          }
          metrics[l.id] = { downloads: j.downloads || 0, downloadsYesterday, downloadsLastDayMs }
        } catch { metrics[l.id] = {} }
      }
      return { metrics, comments: [], payments: [] }
    },
  },
  'web-deploy': {
    channelCategory: 'web-deploy',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const metrics = {}
      for (const l of listings) {
        const url = l.healthUrl
        if (!url) continue
        try {
          const r = await f(url)
          const j = await r.json()
          metrics[l.id] = { healthy: j.ok || j.ready ? 1 : 0 }
        } catch { metrics[l.id] = { healthy: 0 } }
      }
      return { metrics, comments: [], payments: [] }
    },
  },
  // 魔搭（ModelScope）国内镜像仓库：调用公开 OpenAPI 数据集详情。
  // 平台目前只提供累计口径（downloads / likes），没有每日明细接口 → 只写累计值，不写 downloadsYesterday（按 0 展示），
  // 也不参与「近 7 天每日新增」求和（避免把累计值当成每日值重复相加）。
  'model-community': {
    channelCategory: 'model-community',
    async fetch(listings, credRef, io = {}) {
      const f = io.fetch || defaultFetch
      const metrics = {}
      for (const l of listings) {
        // 商品名：优先从 listing 平台地址解析 owner/repo，其次回退默认仓库名
        const repo = modelscopeRepoFromUrl(l.platformUrl || l.repo) || io.modelscopeRepo || process.env.STEWARD_MODELSCOPE_REPO || 'chendb/dsh-project-steward'
        try {
          const r = await f(`https://modelscope.cn/openapi/v1/datasets/${repo}`)
          const j = await r.json()
          const d = j?.data || j?.Data
          if (!d) { metrics[l.id] = {}; continue }
          const downloads = Number.isFinite(Number(d.downloads)) ? Number(d.downloads) : 0
          const likes = Number.isFinite(Number(d.likes)) ? Number(d.likes) : 0
          metrics[l.id] = { downloads, downloadsRaw: downloads, stars: likes, modelscopeLikes: likes, downloadsYesterday: 0 }
        } catch { metrics[l.id] = {} }
      }
      return { metrics, comments: [], payments: [] }
    },
  },
}

// 从魔搭数据集地址解析 owner/repo：https://modelscope.cn/datasets/chendb/dsh-project-steward
export function modelscopeRepoFromUrl(url) {
  const m = /^https?:\/\/(?:www\.)?modelscope\.cn\/(?:datasets|models)\/([^/\s]+)\/([^/\s#?]+)/i.exec(String(url || '').trim())
  return m ? `${m[1]}/${m[2]}` : null
}

export function adapterFor(category) { return adapters[category] || null }
