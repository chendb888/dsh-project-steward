// 项目管家 · M7 StewardService：唯一写入口的领域组装（02 M7 / 06§1）
// 组装 Store + Registry，后续任务挂载 pipeline/listing/ops/collector/market。
import { Store, genId } from './store.js'
import { Registry } from './registry.js'
import { RemoteSource, isRemote, parseNpmSource, githubRepoFor } from './remote.js'
import { Pipeline } from './pipeline.js'
import { ListingMgr } from './listing.js'
import { Ops } from './ops.js'
import { Collector } from './collector-sched.js'
import { deriveMeta } from './collector-sched.js'
import { executePublish, defaultGhToken } from './publish/index.js'
import { extractVersionSection } from './changelog.js'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Market } from './market/analyze.js'
import { Docs } from './docs.js'
import { ChannelImport } from './channel-import.js'
import { WebsiteMgr } from './website.js'

export class StewardService {
  constructor(opts = {}) {
    this.dataDir = opts.dataDir
    this.listeners = new Set()
    this.store = new Store(this.dataDir, { emit: e => this._broadcast(e) })
    this.registry = new Registry(this.store)
    this.remote = new RemoteSource(this.store, opts)
    // 领域模块挂载
    this.ops = new Ops(this)
    this.listing = new ListingMgr(this)
    this.pipeline = new Pipeline(this, { dryRun: opts.dryRun ?? true, confirmGates: opts.confirmGates ?? false, publishIo: opts.publishIo, io: opts.io, runCmd: opts.runCmd })
    this.market = new Market(this, { fetch: opts.fetch })
    this.docs = new Docs(this)
    this.channelImport = new ChannelImport(this)
    this.website = new WebsiteMgr(this)
    this.collector = new Collector(this, { intervalMinutes: opts.collectIntervalMinutes ?? 60, onUrgent: e => this._broadcast({ type: 'steward/urgent', ...e }) })
  }

  _broadcast(e) { for (const fn of this.listeners) { try { fn(e) } catch {} } }
  onChanged(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }

  // ---- registry 门面 ----
  listProjects(filter) {
    let arr = this.registry.list()
    if (filter?.type) arr = arr.filter(p => p.type === filter.type)
    if (filter?.stage) arr = arr.filter(p => p.stage === filter.stage)
    if (filter?.tag) arr = arr.filter(p => (p.tags || []).includes(filter.tag))
    return arr
  }
  getProject(id) { return this.registry.get(id) }
  registerProject(input, actor) { return this.registry.register(input, actor) }
  updateProject(id, patch, actor) { return this.registry.update(id, patch, actor) }
  transitionStage(id, to, actor, reason) { return this.registry.transitionStage(id, to, actor, reason) }
  scanCandidates(roots, opts) { return this.registry.scanCandidates(roots, opts) }

  // ===== 一键部署全市场（FR：项目 → 全部 active 渠道）=====
  _pkgNameOf(project) {
    try { const meta = deriveMeta(project); if (meta.pkgName) return meta.pkgName } catch {}
    for (const l of this.store.list('listings').filter(l => l.projectId === project.id)) {
      const n = parseNpmSource(l.platformUrl || '')
      if (n) return n.name
    }
    try {
      const pkg = JSON.parse(readFileSync(join(String(project.rootPath || ''), 'package.json'), 'utf8'))
      if (pkg.name && !String(pkg.name).startsWith('@local/')) return pkg.name
    } catch {}
    return null
  }
  _latestReleaseVersion(projectId) {
    const rels = this.store.list('releases').filter(r => r.projectId === projectId)
    if (!rels.length) return null
    return rels.slice().sort((a, b) => String(b.releasedAt || '').localeCompare(String(a.releasedAt || '')))[0]?.version || null
  }
  async _marketEvidence({ project, effProject, channel, version, fetchImpl, dry, io }) {
    const pkg = this._pkgNameOf(project)
    const repo = githubRepoFor(project, effProject.rootPath)
    let entry = null
    try {
      const r = await fetchImpl('https://awesome-dsh-plugin.com/plugins.json')
      const j = await r.json()
      const idx = j.plugins || j
      const list = Array.isArray(idx) ? idx : Object.values(idx || {})
      const short = (pkg || '').split('/').pop()
      entry = list.find(x => x.npm === pkg || (short && (x.name || '').includes(short)))
    } catch {}
    if (entry) {
      if (dry) return { kind: 'command', summary: `[dry-run] DSH 市场已有条目 ${entry.name}`, exitCode: 0, dryRun: true, at: new Date().toISOString() }
      const url = repo ? `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/${repo.owner}__${repo.repo}.yml` : channel.url
      return { kind: 'command', summary: `DSH 市场已收录 ${entry.name}${entry.downloads != null ? `（官方市场下载 ${entry.downloads}）` : '（市场侧下载探测中）'}`, exitCode: 0, published: true, command: url, at: new Date().toISOString() }
    }
    let openPr = null
    try {
      if (repo) {
        const token = (this.pipeline.publishIo && Object.prototype.hasOwnProperty.call(this.pipeline.publishIo, 'ghToken')) ? (this.pipeline.publishIo.ghToken || null) : ((process.env.GITHUB_TOKEN || process.env.GH_TOKEN) || defaultGhToken())
        const headers = { 'User-Agent': 'dsh-project-steward' }
        if (token) headers.Authorization = `Bearer ${token}`
        const r = await fetchImpl('https://api.github.com/repos/awesome-dsh-plugin/awesome-dsh-plugin/pulls?state=open&per_page=100', { headers })
        const prs = await r.json()
        if (Array.isArray(prs)) openPr = prs.find(pr => `${pr.title || ''} ${pr.body || ''}`.toLowerCase().includes(repo.repo.toLowerCase()))
      }
    } catch {}
    if (openPr) {
      return { kind: 'command', summary: `DSH 市场收录 PR 审核中：${openPr.html_url || '#' + openPr.number}`, exitCode: 0, submitted: true, command: openPr.html_url, at: new Date().toISOString() }
    }
    return executePublish('market-pr', { project: effProject, run: { version }, channel, dryRun: dry, io })
  }

  // 一键部署全市场：每个项目按其最新版本，在全部 active 渠道上架并刷新数据。
  // opts: { projectId?, version?, dryRun?, collect? } —— 缺省对全部项目；dryRun 缺省走管线配置。
  async deployAll(opts = {}, actor = 'user') {
    const dry = typeof opts.dryRun === 'boolean' ? opts.dryRun : this.pipeline.dryRun
    const all = this.listProjects()
    const targets = Array.isArray(opts.projectIds)
      ? all.filter(p => opts.projectIds.includes(p.id))
      : opts.projectId ? [this.getProject(opts.projectId)].filter(Boolean) : all
    const fetchImpl = this.pipeline.publishIo?.fetch || globalThis.fetch
    const ACTION_BY_CATEGORY = { 'npm-registry': 'npm-publish', 'mirror': 'mirror-verify', 'source-repo': 'github-push', 'plugin-market': 'market-pr', 'game-store': 'itch-butler', 'container-registry': 'docker-push', 'web-deploy': 'web-deploy' }
    const results = []
    for (const project of targets) {
      const out = { projectId: project.id, name: project.name, version: null, channels: [] }
      try {
        const pkgName = this._pkgNameOf(project)
        let ver = opts.version
        if (!ver && pkgName) {
          try {
            const r = await fetchImpl(`https://registry.npmjs.org/${pkgName.replace('/', '%2f')}`)
            if (r.ok !== false) { const j = await r.json(); ver = j?.['dist-tags']?.latest }
          } catch {}
        }
        if (!ver) {
          // 本地源码 / GitHub 仓库 / npm 包：统一兜底读 package.json 版本（本地项目未发布 npm 时也能部署）
          try {
            const root = isRemote(project) ? await this.remote.ensureSnapshot(project) : project.rootPath
            const pkg2 = JSON.parse(readFileSync(join(String(root || ''), 'package.json'), 'utf8'))
            if (pkg2.version) ver = String(pkg2.version)
          } catch {}
        }
        if (!ver) ver = this._latestReleaseVersion(project.id)
        out.version = ver || null
        if (!ver) { out.error = '无法确定版本（无 release / 无 package.json）'; results.push(out); continue }
        const effProject = isRemote(project) ? { ...project, rootPath: await this.remote.ensureSnapshot(project), sourceMode: 'remote' } : project
        // 版本更新说明：优先 CHANGELOG.md 对应版本整节；缺省时用本地 git 最近提交自动生成
        let changelog = extractVersionSection(effProject.rootPath, ver)
        if (!changelog) {
          try {
            const g = spawnSync('git', ['-C', effProject.rootPath, 'log', '--pretty=format:- %s', '-n', '8'], { encoding: 'utf8', timeout: 10000 })
            if (g.status === 0 && (g.stdout || '').trim()) changelog = `## [${ver}]\n\n自动生成（近 8 次提交）：\n${g.stdout.trim()}`
          } catch {}
        }
        if (!changelog) changelog = `Release ${ver}`
        out.changelog = changelog.slice(0, 800)
        let release = this.store.list('releases').find(r => r.projectId === project.id && r.version === ver)
        if (!release) {
          release = await this.store.create('releases', { id: genId('rel'), projectId: project.id, runId: 'run-deploy-all', version: ver, changelog, artifacts: [], releasedAt: new Date().toISOString() }, actor, 'release-deploy-all')
        } else if (!dry && changelog && release.changelog !== changelog) {
          await this.store.update('releases', release.id, d => { d.changelog = changelog }, actor, 'release-changelog').catch(() => {})
          release = { ...release, changelog }
        }
        let anyListed = false
        for (const channel of this.store.list('channels').filter(c => c.status === 'active')) {
          const action = ACTION_BY_CATEGORY[channel.category]
          if (!action) continue
          try {
            let evidence
            if (channel.category === 'plugin-market') evidence = await this._marketEvidence({ project, effProject, channel, version: ver, fetchImpl, dry, io: this.pipeline.publishIo })
            else evidence = await executePublish(action, { project: effProject, run: { version: ver, changelog }, channel, dryRun: dry, io: this.pipeline.publishIo })
            if (evidence?.code === 'ILLEGAL_ON_PROTECTED') { out.channels.push({ channel: channel.name, action, status: 'failed', summary: evidence.summary }); continue }
            const ok = evidence && (evidence.exitCode === 0 || evidence.skipped)
            if (!ok) { out.channels.push({ channel: channel.name, action, status: 'failed', summary: evidence?.summary || '' }); continue }
            if (dry) { out.channels.push({ channel: channel.name, action, status: 'dry-run', summary: evidence.summary }); continue }
            if (!dry && channel.category === 'source-repo') {
              // 同步 GitHub Release（版本更新介绍作为 release notes）
              try {
                const relEv = await executePublish('github-release', { project: effProject, run: { version: ver, changelog }, channel, dryRun: dry, io: this.pipeline.publishIo })
                if (relEv && relEv.exitCode === 0) evidence.summary = (evidence.summary || '') + '；' + (relEv.summary || 'GitHub Release 已同步')
                else evidence.summary = (evidence.summary || '') + '；GitHub Release 未创建：' + (relEv?.summary || '')
              } catch (e) { evidence.summary = (evidence.summary || '') + '；GitHub Release 失败：' + String(e.message || e) }
            }
            const r = await this.listing.autoListFromPublish({ project, channel, release, action, evidence, rootPath: effProject.rootPath, actor })
            if (r.status === 'listed') anyListed = true
            out.channels.push({ channel: channel.name, action, status: r.status, listingId: r.listingId, summary: evidence.summary })
          } catch (e) {
            out.channels.push({ channel: channel.name, action, status: 'error', error: String(e.message || e) })
          }
        }
        if (anyListed) await this.transitionStage(project.id, 'operating', actor, '一键部署全市场').catch(() => {})
        await this.ops.addEvent({ projectId: project.id, kind: 'milestone', severity: 'info', text: `一键部署全市场：版本 ${ver}；` + out.channels.map(c => `${c.channel}:${c.status}`).join('，') }, actor).catch(() => {})
      } catch (e) { out.error = String(e.message || e) }
      results.push(out)
    }
    if (opts.collect !== false) { try { await this.collector.collectNow() } catch {} }
    return { dryRun: dry, results }
  }

  // ---- 聚合投影 ----
  overview() {
    const projects = this.registry.list()
    const byStage = {}, byType = {}
    for (const p of projects) {
      byStage[p.stage] = (byStage[p.stage] || 0) + 1
      byType[p.type] = (byType[p.type] || 0) + 1
    }
    const runs = this.store.listRuns()
    const blockedRuns = runs.filter(r => r.status === 'blocked')
    const reminders = this.store.list('reminders').filter(r => r.status === 'active')
    const now = Date.now()
    const expiredReminders = reminders.filter(r => Date.parse(r.dueAt) < now)
    const listings = this.store.list('listings')
    const rejected = listings.filter(l => l.status === 'rejected')
    const anomalies = [
      ...blockedRuns.map(r => ({ kind: 'blocked-run', ref: r.id, projectId: r.projectId })),
      ...rejected.map(l => ({ kind: 'rejected-listing', ref: l.id, projectId: l.projectId })),
      ...expiredReminders.map(r => ({ kind: 'expired-reminder', ref: r.id, projectId: r.projectId })),
    ]
    const listedListings = listings.filter(l => l.status === 'listed')
    const listedProjects = new Set(listedListings.map(l => l.projectId)).size
    return {
      counts: { projects: projects.length, byStage, byType, listed: listedProjects, listedListings: listedListings.length },
      anomalies,
      recent: this._recentJournal(10),
    }
  }

  storeSummary() {
    const projects = this.registry.list()
    const metrics = this.store.list('metrics')
    const totals = { downloads: 0, views: 0, comments: 0, revenue: 0, downloadsCumulative: 0, downloadsYesterday: 0, organicYesterday: 0, viewsYesterday: 0, clones: 0, clonesYesterday: 0 }
    const perProject = []
    const chOrder = ['npm-registry', 'mirror', 'source-repo', 'plugin-market']
    const rank = {}
    for (const c of this.store.list('channels')) { const i = chOrder.indexOf(c.category); rank[c.id] = i < 0 ? 90 : i }
    for (const p of projects) {
      const ms = metrics.filter(m => m.projectId === p.id)
      const latest = latestByDate(ms)
      const sum = { downloads: 0, views: 0, comments: 0, revenue: 0, downloadsCumulative: 0, downloadsYesterday: 0, organicYesterday: 0, viewsYesterday: 0, clones: 0, clonesYesterday: 0 }
      const channels = []
      for (const m of latest) {
        const x = m.metrics
        sum.downloads += x.downloads || 0
        sum.views += x.views || 0
        sum.comments += x.comments || 0
        sum.revenue += x.revenue || 0
        sum.downloadsCumulative += x.downloadsRaw || x.downloads || 0
        sum.downloadsYesterday += x.downloadsYesterday || 0
        sum.organicYesterday += x.organicYesterday || 0
        sum.viewsYesterday += x.viewsYesterday || 0
        sum.clones += x.clones || 0
        sum.clonesYesterday += x.clonesYesterday || 0
        channels.push({ channelId: m.channelId, date: m.date, downloads: x.downloadsRaw || x.downloads || 0, downloadsYesterday: x.downloadsYesterday || 0, downloadsLastDayMs: x.downloadsLastDayMs || 0, views: x.views || 0, comments: x.comments || 0, clones: x.clones || 0, revenue: x.revenue || 0, stars: x.stars || 0, forks: x.forks || 0, marketDownloads: x.marketDownloads || 0, marketDownloadsNpm: x.marketDownloadsNpm || 0, marketDownloadsNpmmirror: x.marketDownloadsNpmmirror || 0, marketCheckedAtMs: x.marketCheckedAtMs || 0, marketSinceMs: x.marketSinceMs || 0, marketUntilMs: x.marketUntilMs || 0 })
      }
      // 固定渠道顺序（npm → npmmirror → GitHub → DSH市场），避免不同项目行序不一致
      channels.sort((a, b) => (rank[a.channelId] ?? 89) - (rank[b.channelId] ?? 89))
      for (const k of Object.keys(totals)) totals[k] += sum[k]
      perProject.push({ projectId: p.id, name: p.name, type: p.type, stage: p.stage, channels, ...sum })
    }
    return { totals, perProject }
  }

  _recentJournal(n) {
    try {
      const entries = this.store._readJournal()
      return entries.slice(-n).reverse().map(e => ({ seq: e.seq, at: e.at, actor: e.actor, entity: e.entity, entityId: e.entityId, action: e.action }))
    } catch { return [] }
  }
}

function latestByDate(metrics) {
  const map = new Map()
  for (const m of metrics) {
    const key = m.channelId || '_'
    const cur = map.get(key)
    if (!cur || m.date > cur.date) map.set(key, m)
  }
  return [...map.values()]
}
