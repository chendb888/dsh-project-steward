// M14 · Market 分析：多维对比 + 优势研判 + 市场空白（03§6b / FR6）。
import { MarketReport, MarketGap, Verdict } from '../schemas.js'
import { genId, storeError } from '../store.js'
import { discoverCompetitors } from './discover.js'
import { buildComparison } from './features.js'
import { isRemote } from '../remote.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const now = () => new Date().toISOString()
const defaultFetch = (...a) => globalThis.fetch(...a)
const median = arr => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

export class Market {
  constructor(service, opts = {}) {
    this.service = service
    this.store = service.store
    this.discover = opts.discover || discoverCompetitors
    this.fetch = opts.fetch
    this.demandSignals = opts.demandSignals || {}
  }

  async scan(projectId, actor = 'agent') {
    const projects = projectId ? [this.service.getProject(projectId)].filter(Boolean) : this.service.listProjects()
    const reports = []
    for (const p of projects) reports.push(await this.compare(p.id, actor))
    return reports
  }

  async compare(projectId, actor = 'agent', opts = {}) {
    const project = this.service.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    // 竞品来源：npm 搜索（名称精确匹配）+ GitHub 搜索（按类型限制）+ 魔搭数据集搜索；去重 by url，排除自身及同账号项目
    const raw = await this.discover(project, { fetch: this.fetch })
    const existing = this.store.readMarketReport(projectId)
    let competitors = raw.map(c => ({
      id: c.id || genId('mc'), projectId, name: c.name, url: c.url,
      stars: c.stars, downloads: c.downloads, price: c.price, lastUpdate: c.lastUpdate || c.date,
      features: c.features || c.tags || [], tags: c.tags || [], rating: c.rating, fetchedAt: c.fetchedAt || now(),
    }))
    // 本项目热度（每渠道取最新一条快照，避免把同一渠道多天的累计值重复相加；DSH市场快照仅供参考不重复计入）。
    // 口径：star = 真正被收藏/点赞的指标。GitHub 取 stars；魔搭取 likes（stars 字段存的就是 likes）；npm/npmmirror 无 star 概念不参与。
    const ms = this.store.list('metrics').filter(m => m.projectId === projectId)
    const latestByCh = new Map()
    for (const m of ms) { const cur = latestByCh.get(m.channelId); if (!cur || m.date > cur.date) latestByCh.set(m.channelId, m) }
    const counted = [...latestByCh.values()].filter(m => this.store.get('channels', m.channelId)?.category !== 'plugin-market')
    const chCat = id => this.store.get('channels', id)?.category || ''
    // 自己：热度 = GitHub stars + 魔搭 likes（同口径）；下载 = npm + npmmirror + 魔搭（不含 DSH 市场参考快照）
    const myStars = counted.reduce((a, m) => {
      const cat = chCat(m.channelId)
      if (cat === 'source-repo') return a + (m.metrics.stars || 0)
      if (cat === 'model-community') return a + (m.metrics.modelscopeLikes ?? m.metrics.stars ?? 0)
      return a
    }, 0)
    const myDownloads = counted.reduce((a, m) => a + (m.metrics.downloads || 0), 0)
    // 竞品：npm 竞品没有 stars/downloads 字段（undefined）不参与中位数（避免被当 0 拉低/抬高）；有值的（GitHub/魔搭）才参与
    const nums = arr => arr.filter(v => typeof v === 'number' && Number.isFinite(v))
    const compStars = nums(competitors.map(c => c.stars))
    const compDownloads = nums(competitors.map(c => c.downloads))
    const medStars = median(compStars), medDownloads = median(compDownloads)
    // 多维评分（0–1）：缺失→0.5 中性；对方>0 用比值；对方=0 且我方>0 → 1
    const score = (mine, theirs) => (theirs > 0 ? Math.min(1, mine / theirs) : (mine > 0 ? 1 : 0.5))
    const dimensions = {
      popularity: round(compStars.length ? score(myStars, medStars) : 0.5),
      stars: round(compStars.length ? score(myStars, medStars) : 0.5),
      downloads: round(compDownloads.length ? score(myDownloads, medDownloads) : 0.5),
      activity: project.lastReleaseAt ? 0.7 : 0.4,
      differentiation: round(uniqueFeatureRatio(project, competitors)),
    }
    const avg = round(Object.values(dimensions).reduce((a, b) => a + b, 0) / Object.values(dimensions).length)
    const crowded = competitors.length >= 5
    let verdict
    if (avg >= 0.6 || dimensions.differentiation >= 0.6) verdict = 'worth-continuing'
    else if (crowded && avg < 0.35) verdict = 'red-ocean-caution'
    else verdict = 'needs-differentiation'
    const strengths = [], weaknesses = []
    if (dimensions.popularity >= 0.6) strengths.push('热度领先同类中位数')
    if (dimensions.differentiation >= 0.6) strengths.push('具备差异化特性')
    if (dimensions.downloads < 0.4) weaknesses.push('下载量低于同类中位数')
    if (crowded) weaknesses.push(`同类竞品 ${competitors.length} 个，市场拥挤`)
    if (!project.lastReleaseAt) weaknesses.push('尚无发布记录')
    const summary = `对比 ${competitors.length} 个同类竞品（来自 npm / GitHub / 魔搭），综合得分 ${avg}。研判：${verdictLabel(verdict)}。证据驱动，供店主决策，不替决策。`
    // 竞品数量上限（三平台搜索可能超过页面适宜长度）
    if (opts?.limit && competitors.length > opts.limit) competitors = competitors.slice(0, opts.limit)
    // R32：按本项目功能逐项对比 + 多维雷达图
    let featureComparison
    try {
      // 远程-only 项目（GitHub 仓库 / npm 包 URL）：先从源码快照读 README，否则特征对比与雷达图会缺失
      const root = isRemote(project) ? await this.service.remote.ensureSnapshot(project) : project.rootPath
      const myReadme = readFileSync(join(root, 'README.md'), 'utf8')
      featureComparison = await buildComparison(project, myReadme, competitors, { fetch: this.fetch, limit: 5 })
      // 我的下载量（与竞品列同口径）填入功能矩阵首行，方便直接对照
      if (featureComparison.matrix?.[0]) featureComparison.matrix[0].downloads = myDownloads
      // 注入我的真实热度到雷达首系列（同口径：star/likes 对竞品 star/likes；无竞品 star 数据时用 0.5 中性）
      if (featureComparison.radar?.series?.[0]) {
        featureComparison.radar.series[0].values[1] = compStars.length > 0 ? round(Math.min(1, myStars / Math.max(1, medStars))) : (myStars > 0 ? 1 : 0.5)
      }
    } catch { featureComparison = undefined }
    const report = MarketReport.parse({
      projectId, competitors: competitors.map(stripPrivate), dimensions, verdict,
      strengths, weaknesses, summary, generatedAt: now(), source: 'auto', featureComparison,
    })
    this.store.writeMarketReport(report)
    this.service._broadcast({ type: 'steward/changed', entity: 'market-report', entityId: projectId, action: 'compare' })
    return report
  }

  async gaps(channelIds, actor = 'agent', opts = {}) {
    // 市场机会雷达 2.0：
    //   需求热度 = GitHub 前 5 仓库 star 合计（对数刻度 0–100，10 万★=100）；另参考 npm 前 5 月下载、魔搭前 5 下载。
    //   竞争强度 = GitHub 第 1 名 star 换算 0–100（10 万★=100）——头部越强，越难切入。
    //   机会分   = 需求热度 × (100 − 竞争强度) / 100。
    // 任何数据源取不到（如 GitHub 限流）→ 标记「数据不足」/「—」，不再把缺失当 0；GitHub 搜索必须带 token（未鉴权会被限流返回空）。
    const f = this.fetch || defaultFetch
    const niches = opts.niches || this._defaultNiches()
    this.store.data['market-gaps'].clear()
    this.store._writeCollection('market-gaps')
    const gaps = []
    for (const niche of niches.slice(0, opts.limit || 8)) {
      const probe = await this._probeNiche(niche, f)
      const s = scoreNiche(probe)
      const gap = MarketGap.parse({
        id: genId('mg'), category: niche, niche, channelIds: [],
        supplyCount: probe.github.length, demandSignal: s.ghTop5, competition: s.competitionScore,
        gapScore: s.opportunity, demandScore: s.demandScore, competitionScore: s.competitionScore,
        grade: s.grade, action: s.action, demandEvidence: s.demandEvidence, competitionEvidence: s.competitionEvidence,
        demandBasis: s.basis, opportunity: s.text,
        examples: probe.evidence.map(e => e.name), evidence: probe.evidence, fetchedAt: now(),
      })
      await this.store.create('market-gaps', gap, actor, 'market-gap')
      gaps.push(gap)
    }
    return gaps.sort((a, b) => b.gapScore - a.gapScore)
  }

  _defaultNiches() {
    // 细分方向只取有意义的词：基础清单 + 项目 tags（过滤 github/npm/dsh/看板 这类泛词）
    const base = ['dsh plugin', 'project board kanban', 'ai project management', 'insurance claim assistant', 'cargo insurance', 'underwriting assistant', 'ai agent tool', 'llm workflow automation', 'godot strategy game']
    const JUNK = /^(github|npm|dsh|看板|可视化|白盒|插件|工具|ai)$/i
    const tags = this.service.listProjects().flatMap(p => p.tags || []).map(t => String(t).trim()).filter(t => t && !JUNK.test(t))
    return [...new Set([...base, ...tags])].slice(0, 8)
  }

  // GitHub token（搜索 API 未鉴权 10 次/分钟、很快限流 → 之前需求/竞争全 0 的根因）
  _githubToken() {
    if (this._ghTok !== undefined) return this._ghTok
    let t = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ''
    if (!t) {
      try { const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 10000 }); t = r.status === 0 ? String(r.stdout || '').trim() : '' } catch {}
    }
    this._ghTok = t
    return t
  }

  async _probeNiche(niche, f) {
    const out = { niche, github: [], npm: [], modelscope: [], evidence: [], notes: [] }
    // 1) GitHub 仓库搜索（带 token）
    try {
      const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-project-steward' }
      const token = this._githubToken()
      if (token) headers.Authorization = `Bearer ${token}`
      const r = await f(`https://api.github.com/search/repositories?q=${encodeURIComponent(niche)}&per_page=5&sort=stars`, { headers })
      const j = await r.json()
      if (j && Array.isArray(j.items)) {
        out.github = j.items.slice(0, 5).map(x => ({ name: x.full_name, url: x.html_url, stars: x.stargazers_count || 0, lastUpdate: x.pushed_at || '' }))
      } else if (j?.message) out.notes.push('GitHub: ' + String(j.message).slice(0, 100))
    } catch (e) { out.notes.push('GitHub 请求失败') }
    // 2) npm：前 20 个搜索结果按「细分词命中」过滤（npm 搜索是模糊匹配，会把 assistant-ui、cargo-ai 之类算进来），再取前 5 + 各自近 30 天下载量
    //    不用 search 的 total —— 它是模糊匹配总数，几十万没参考意义
    try {
      const r = await f(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(niche)}&size=20`)
      const j = await r.json()
      const all = (j.objects || []).map(o => ({
        name: o.package?.name,
        url: o.package?.links?.npm || (o.package?.name ? `https://www.npmjs.com/package/${o.package.name}` : ''),
        downloads: 0,
        text: [o.package?.name, o.package?.description, ...(o.package?.keywords || [])].join(' ').toLowerCase(),
      })).filter(x => x.name)
      const items = all.filter(it => npmRelevant(it.text, niche)).slice(0, 5)
      for (const it of items) {
        delete it.text
        try {
          const dr = await f(`https://api.npmjs.org/downloads/point/last-month/${it.name.replace('/', '%2f')}`)
          const dj = await dr.json()
          if (Number.isFinite(dj?.downloads)) it.downloads = dj.downloads
        } catch {}
      }
      out.npm = items
    } catch {}

    // 3) 魔搭（ModelScope）数据集搜索
    try {
      const q = new URLSearchParams({ search: niche, page_size: '5', page_number: '1' })
      const r = await f(`https://modelscope.cn/openapi/v1/datasets?${q}`)
      if (r && r.ok !== false) {
        const j = await r.json()
        const ds = j?.data?.datasets || j?.data?.Datasets || []
        out.modelscope = ds.slice(0, 5).map(d => ({ name: d.id || d.display_name, url: `https://modelscope.cn/datasets/${d.id}`, downloads: Number(d.downloads) || 0, likes: Number(d.likes) || 0 }))
      }
    } catch {}
    // 证据：GitHub 前 3（接口已 sort=stars）、npm 前 3、魔搭前 2
    for (const x of out.github.slice(0, 3)) out.evidence.push({ name: x.name, url: x.url, stars: x.stars })
    for (const x of out.npm.slice(0, 3)) if (x.url) out.evidence.push({ name: x.name, url: x.url, downloads: x.downloads || undefined })
    for (const x of out.modelscope.slice(0, 2)) out.evidence.push({ name: x.name, url: x.url, stars: x.likes || undefined, downloads: x.downloads || undefined })
    return out
  }

  // R56 · DSH 插件周榜：读官方市场索引，TOP10 + 我的商品排名（缓存1h）
  async ranking(force = false) {
    const cachePath = join(this.store.dataDir || 'data', 'market-ranking.json')
    if (!force) { try { const c = JSON.parse(readFileSync(cachePath, 'utf8')); if (Date.now() - c.at < 3600e3) return c } catch {} }
    const f = this.fetch || defaultFetch
    let list = []
    try { const j = await (await f('https://awesome-dsh-plugin.com/plugins.json')).json(); const a = j.plugins || j; list = Array.isArray(a) ? a : Object.values(a) } catch {}
    const sorted = list.filter(e => typeof e.downloads === 'number').sort((a, b) => b.downloads - a.downloads)
    const top = sorted.slice(0, 10).map((e, i) => ({ rank: i + 1, name: e.name, owner: e.owner, downloads: e.downloads }))
    const mine = this.service.listProjects().map(p => {
      const short = (p.remote || p.name || '').split('/').pop()
      const idx = sorted.findIndex(e => (e.name || '') === short || (e.name || '').includes(short))
      return { name: p.name, rank: idx >= 0 ? idx + 1 : null, downloads: idx >= 0 ? sorted[idx].downloads : 0 }
    })
    const out = { at: Date.now(), total: sorted.length, top, mine }
    try { writeFileSync(cachePath, JSON.stringify(out)) } catch {}
    return out
  }
}

function uniqueFeatureRatio(project, competitors) {
  const myTags = new Set(project.tags || [])
  if (!myTags.size) return 0.5
  const compTags = new Set(competitors.flatMap(c => c.tags || []))
  const unique = [...myTags].filter(t => !compTags.has(t)).length
  return unique / myTags.size
}
function stripPrivate(c) { const { _description, ...rest } = c; return rest }
function round(n) { return Math.round(n * 100) / 100 }
function verdictLabel(v) { return { 'worth-continuing': '值得继续', 'needs-differentiation': '需差异化', 'red-ocean-caution': '红海慎入' }[v] }

// ---- 市场机会打分（0–100，对数刻度；透明可解释） ----
export function scoreNiche(probe) {
  const gh = probe.github || []
  const npm = probe.npm || []
  const ms = probe.modelscope || []
  const stars = gh.map(x => x.stars || 0).sort((a, b) => b - a)
  const ghTop5 = stars.slice(0, 5).reduce((a, b) => a + b, 0)
  const top1 = stars[0] || 0
  const npmDl = npm.reduce((a, x) => a + (x.downloads || 0), 0)
  const msDl = ms.reduce((a, x) => a + (x.downloads || 0), 0)

  if (!gh.length && !npm.length && !ms.length) {
    return { ghTop5: 0, demandScore: undefined, competitionScore: undefined, opportunity: 0, grade: '数据不足',
      action: (probe.notes && probe.notes[0]) || '三家数据源都没有结果，稍后重试',
      demandEvidence: '—', competitionEvidence: '—', basis: (probe.notes || []).join('；') || '无数据', text: '数据不足，无法判断' }
  }

  // 对数刻度 0–100：需求看 GitHub 前 5 星数合计（10 万 → 100 分）；npm 月下载 1000 万 → 100；魔搭下载 100 万 → 100
  const scale = (v, cap) => (v > 0 ? Math.min(100, Math.round((Math.log10(1 + v) / Math.log10(cap)) * 100)) : 0)
  const candidate = []
  if (gh.length) candidate.push(scale(ghTop5, 100000))
  if (npmDl > 0) candidate.push(scale(npmDl, 10000000))
  if (msDl > 0) candidate.push(scale(msDl, 1000000))
  const demandScore = candidate.length ? Math.max(...candidate) : 0
  const competitionScore = scale(top1, 100000)
  const opportunity = demandScore > 0 ? Math.round((demandScore * (100 - competitionScore)) / 100) : 0

  let grade, action
  if (opportunity >= 60) { grade = '机会大'; action = '需求已被验证、头部还不算强——值得优先切入' }
  else if (opportunity >= 30) { grade = '有机会'; action = '需求中等、竞争一般——找一个更细的切口' }
  else if (opportunity >= 15) { grade = '竞争激烈'; action = '有需求但头部已经很强——避开正面，做差异' }
  else if (demandScore < 20) { grade = '需求不足'; action = '需求信号弱——先验证再投入' }
  else { grade = '红海'; action = '需求很大但头部极强——新进入很难' }

  const fmt = n => Number(n).toLocaleString('en-US')
  const demandEvidence = `GitHub 前 5 仓库 ★${fmt(ghTop5)} · npm 前 5 月下载 ${fmt(npmDl)} · 魔搭前 5 下载 ${fmt(msDl)}`
  const competitionEvidence = top1 ? `头部第 1 名 ★${fmt(top1)}` : '无 GitHub 数据'
  const basis = `需求 ${demandScore}/100（${demandEvidence}）；竞争 ${competitionScore}/100（${competitionEvidence}）；机会 ${opportunity}`
  const text = `${grade}：需求热度 ${demandScore}/100，竞争强度 ${competitionScore}/100 → 机会分 ${opportunity}/100。${action}。`
  return { ghTop5, demandScore, competitionScore, opportunity, grade, action, demandEvidence, competitionEvidence, basis, text }
}

// 细分词：去掉泛词后按非字母数字切词（>=3 字符）
function nicheTokens(niche) {
  const STOP = new Set(['ai', 'app', 'apps', 'tool', 'tools', 'assistant', 'plugin', 'plugins', 'the', 'and', 'for', 'with', 'platform', 'system', 'service'])
  return String(niche || '').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !STOP.has(t))
}
// npm 模糊搜索结果的相关性过滤：<=2 个词要全部命中；>=3 个词要命中过半
export function npmRelevant(text, niche) {
  const toks = nicheTokens(niche)
  if (!toks.length) return true
  const t = String(text || '').toLowerCase()
  const hits = toks.filter(k => t.includes(k)).length
  const need = toks.length <= 2 ? toks.length : Math.ceil(toks.length / 2)
  return hits >= need
}
