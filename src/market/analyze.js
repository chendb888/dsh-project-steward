// M14 · Market 分析：多维对比 + 优势研判 + 市场空白（03§6b / FR6）。
import { MarketReport, MarketGap, Verdict } from '../schemas.js'
import { genId, storeError } from '../store.js'
import { discoverCompetitors } from './discover.js'
import { buildComparison } from './features.js'
import { isRemote } from '../remote.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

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
    // R34：真实市场空白研判——按细分 niche 实搜平台供给+需求代理+竞争强度，多因子打分（非简单比值）。
    const f = this.fetch || defaultFetch
    const niches = opts.niches || this._defaultNiches()
    // R36：每次重算清空旧空白记录（避免旧假数据/重复累积残留）
    this.store.data['market-gaps'].clear()
    this.store._writeCollection('market-gaps')
    const gaps = []
    for (const niche of niches.slice(0, opts.limit || 8)) {
      const probe = await this._probeNiche(niche, f)
      // 供给 = npm + GitHub + 魔搭（国内 AI 社区）
      const supply = probe.npmTotal + probe.ghTotal + probe.msTotal
      const demand = probe.topStarsSum // 需求代理：头部产品 star/likes 总量（已被验证的兴趣）
      const competition = probe.avgStars // 竞争强度：头部平均 star/likes
      const demandFactor = Math.min(1, demand / 1000)
      const scarcityFactor = 1 / Math.log10(supply + 10)
      const weaknessFactor = 1 - Math.min(1, competition / 500)
      const gapScore = round(demandFactor * scarcityFactor * weaknessFactor * 100, 1)
      const verdict = gapScore >= 25 ? '空白机会显著' : gapScore >= 10 ? '潜在机会' : demand < 50 ? '需求未验证' : '竞争饱和'
      const gap = MarketGap.parse({
        id: genId('mg'), category: niche, niche, channelIds: [],
        supplyCount: supply, demandSignal: demand, competition: round(competition, 1), gapScore,
        demandBasis: `npm 供给 ${probe.npmTotal} + GitHub 供给 ${probe.ghTotal} + 魔搭供给 ${probe.msTotal}；头部 star/likes 合计 ${demand}，平均 ${round(competition, 1)}`,
        opportunity: `「${niche}」${verdict}：市场供给 ${supply} 个（npm/GitHub/魔搭），头部需求信号 ${demand} star/likes，竞争强度 ${round(competition, 1)}。${gapScore >= 10 ? '供给相对稀缺或 incumbent 较弱，可切入。' : '需求未验证或竞争饱和，慎入。'}`,
        examples: probe.evidence.map(e => e.name), evidence: probe.evidence, fetchedAt: now(),
      })
      await this.store.create('market-gaps', gap, actor, 'market-gap')
      gaps.push(gap)
    }
    return gaps.sort((a, b) => b.gapScore - a.gapScore)
  }

  _defaultNiches() {
    // 结合本店项目领域 + 通用热门细分
    const base = ['dsh plugin', 'project board kanban', 'insurance claim assistant', 'cargo insurance', 'underwriting assistant', 'godot strategy game', 'ai agent tool', 'llm workflow automation']
    const fromProjects = this.service.listProjects().flatMap(p => (p.tags || []).slice(0, 1))
    return [...new Set([...fromProjects, ...base])]
  }

  async _probeNiche(niche, f) {
    let npmTotal = 0, ghTotal = 0, msTotal = 0, topStarsSum = 0, avgStars = 0
    let ghStarAvg = null, msStarAvg = null
    const evidence = []
    try {
      const r = await f(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(niche)}&size=5`)
      const j = await r.json()
      npmTotal = j.total || 0
      for (const o of (j.objects || []).slice(0, 3)) {
        const p = o.package || {}
        evidence.push({ name: p.name, url: p.links?.npm, downloads: undefined })
      }
    } catch {}
    try {
      const r = await f(`https://api.github.com/search/repositories?q=${encodeURIComponent(niche)}&per_page=5&sort=stars`, { headers: { Accept: 'application/vnd.github+json' } })
      const j = await r.json()
      ghTotal = j.total_count || 0
      const items = j.items || []
      const stars = items.map(x => x.stargazers_count || 0)
      topStarsSum += stars.slice(0, 3).reduce((a, b) => a + b, 0)
      ghStarAvg = stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null
      for (const x of items.slice(0, 3)) evidence.push({ name: x.full_name, stars: x.stargazers_count, url: x.html_url })
    } catch {}
    // 魔搭（ModelScope）数据集搜索：国内 AI 社区供给与热度（likes 作 star 代理）
    try {
      const q = new URLSearchParams({ search: niche, page_size: '5', page_number: '1' })
      const r = await f(`https://modelscope.cn/openapi/v1/datasets?${q}`)
      if (r && r.ok !== false) {
        const j = await r.json()
        const ds = j?.data?.datasets || j?.data?.Datasets || []
        msTotal = j?.data?.total_count ?? ds.length
        const likes = ds.map(d => Number(d.likes) || 0)
        topStarsSum += likes.slice(0, 3).reduce((a, b) => a + b, 0)
        msStarAvg = likes.length ? likes.reduce((a, b) => a + b, 0) / likes.length : null
        for (const d of ds.slice(0, 2)) evidence.push({ name: d.id || d.display_name || 'modelscope-dataset', stars: Number(d.likes) || 0, url: `https://modelscope.cn/datasets/${d.id}` })
      }
    } catch {}
    // 竞争强度 = GitHub 与魔搭头部平均 star/likes 的均值（各有数据才参与，缺失不臆断）
    const avgs = [ghStarAvg, msStarAvg].filter(v => v !== null)
    avgStars = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : 0
    return { npmTotal, ghTotal, msTotal, topStarsSum, avgStars, evidence: evidence.slice(0, 8) }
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
