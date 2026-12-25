// 项目管家 · M7 StewardService：唯一写入口的领域组装（02 M7 / 06§1）
// 组装 Store + Registry，后续任务挂载 pipeline/listing/ops/collector/market。
import { Store, genId, storeError } from './store.js'
import { Registry } from './registry.js'
import { RemoteSource, isRemote, parseNpmSource, githubRepoFor } from './remote.js'
import { Pipeline } from './pipeline.js'
import { ListingMgr } from './listing.js'
import { Ops } from './ops.js'
import { Collector } from './collector-sched.js'
import { deriveMeta } from './collector-sched.js'
import { executePublish, defaultGhToken, rollbackToVersion } from './publish/index.js'
import { extractVersionSection } from './changelog.js'
import { extractAiCardSection } from './ai-card.js'
import { spawnSync } from 'node:child_process'
import { semverCompare } from './pipeline.js'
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

  // 一键部署全市场 = 工作流（run）：创建 run，按模板步骤执行（版本说明校验 → npm → 镜像 → GitHub → GitHub Release → DSH市场），
  // 步骤与证据会出现在"发布记录"中；run 完成后由管线自动建 release（含版本更新说明）与 listing，再刷新运营数据。
  async _ensureDeployWorkflowTemplate(appliesTo) {
    const s = (name, kind, extra = {}) => ({ name, kind, blocking: false, waivable: true, ...extra })
    const steps = [
      s('release-notes', 'auto-publish', { publishAction: 'release-notes', blocking: true }),
      s('readme-exists', 'auto-check', { checker: 'readme-exists', blocking: true }),
      s('changelog-nonempty', 'auto-check', { checker: 'changelog-nonempty', blocking: true }),
      s('ai-card', 'auto-publish', { publishAction: 'ai-card', blocking: true }),
      s('npm-publish', 'auto-publish', { publishAction: 'npm-publish' }),
      s('mirror-verify', 'auto-publish', { publishAction: 'mirror-verify' }),
      s('modelscope-sync', 'auto-publish', { publishAction: 'modelscope-sync' }),
      s('github-push', 'auto-publish', { publishAction: 'github-push' }),
      s('github-release', 'auto-publish', { publishAction: 'github-release' }),
      s('project-intro', 'manual', { blocking: true, guide: '项目介绍 · AI 介绍卡（按 SKILL steward-project-intro 执行）：每次上架/更新都要在项目的各个市场和仓库写好项目介绍——GitHub 仓库 About description（+ ai-card topic）、魔搭（ModelScope）数据集简介、npm/npmmirror README 等都必须含方便 AGENT 阅读的 AI 介绍卡（AI Usage Card）。完成后用 steward_release_manual 回填 passed。' }),
      s('market-pr', 'auto-publish', { publishAction: 'market-pr', mode: 'ensure' }),
    ]
    const existing = this.store.list('templates').find(t => t.id === 'tpl-deploy-all')
    if (existing) {
      if (JSON.stringify(existing.steps) !== JSON.stringify(steps)) {
        await this.store.update('templates', 'tpl-deploy-all', d => { d.steps = steps }, 'system', 'deploy-workflow-template')
      }
      return 'tpl-deploy-all'
    }
    await this.store.create('templates', { id: 'tpl-deploy-all', appliesTo: appliesTo || 'dsh-plugin', steps }, 'system', 'deploy-workflow-template')
    return 'tpl-deploy-all'
  }

  // 一键部署全市场：每个项目按其最新版本，在全部 active 渠道上架并刷新数据。
  // opts: { projectId?, projectIds?, version?, dryRun?, collect? } —— 缺省对全部项目；dryRun 缺省走管线配置。
  async deployAll(opts = {}, actor = 'user') {
    const dry = typeof opts.dryRun === 'boolean' ? opts.dryRun : this.pipeline.dryRun
    const all = this.listProjects()
    const targets = Array.isArray(opts.projectIds)
      ? all.filter(p => opts.projectIds.includes(p.id))
      : opts.projectId ? [this.getProject(opts.projectId)].filter(Boolean) : all
    const fetchImpl = this.pipeline.publishIo?.fetch || globalThis.fetch
    const catOfAction = { 'npm-publish': 'npm-registry', 'mirror-verify': 'mirror', 'modelscope-sync': 'model-community', 'github-push': 'source-repo', 'github-release': 'source-repo', 'market-pr': 'plugin-market', 'itch-butler': 'game-store', 'docker-push': 'container-registry', 'web-deploy': 'web-deploy' }
    const results = []
    for (const project of targets) {
      const out = { projectId: project.id, name: project.name, version: null, runId: null, runStatus: null, channels: [], steps: [], warnings: [] }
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
        const tplId = await this._ensureDeployWorkflowTemplate(project.type)
        // 上次一键部署被阻断（如版本说明未就绪）时自动清理，允许修正后重新发起
        for (const old of this.pipeline.listRuns(project.id)) {
          if ((old.status === 'blocked' || old.status === 'running') && old.templateId === tplId) {
            try { await this.pipeline.cancelRun(old.id, '一键部署重新发起（清理上次未完成的一键部署工作流）', actor) } catch {}
          }
        }
        const run = await this.pipeline.startRun({ projectId: project.id, version: ver, templateId: tplId, allowRegression: true, reason: '一键部署全市场：同步当前版本到全部渠道', dryRun: dry }, actor)
        out.runId = run.id
        for (const step of run.steps) {
          try {
            const st = await this.pipeline.executeStep(run.id, step.name, {}, actor)
            const warn = st.status === 'failed' && (step._def?.blocking === false)
            out.steps.push({ name: st.name, status: st.status, summary: st.evidence?.summary || '', warning: warn })
            if (warn) out.warnings.push(`${st.name}：${st.evidence?.summary || '未通过'}`)
            if (st.status === 'failed' && step._def?.blocking !== false) {
              // 发布前门禁（版本说明 / README / CHANGELOG）未通过：阻断发布，后续步骤不执行
              out.error = `发布前门禁未通过（${st.name}）：${st.evidence?.summary || '未通过'}`
              break
            }
          } catch (e) {
            out.steps.push({ name: step.name, status: 'error', error: String(e.message || e) })
            out.warnings.push(`${step.name}：${String(e.message || e)}`)
          }
        }
        const finalRun = this.store.readRun(run.id) || run
        out.runStatus = finalRun.status
        const release = this.store.list('releases').find(r => r.projectId === project.id && r.version === ver)
        if (release?.changelog) out.changelog = String(release.changelog).slice(0, 800)
        // 渠道结果：完成时取自该版本 listing（步骤失败不会把已上架渠道误标失败）；dry-run 时取自步骤状态
        for (const category of [...new Set(Object.values(catOfAction))]) {
          const ch = this.store.list('channels').find(c => c.category === category)
          if (!ch) continue
          const stepsForCat = finalRun.steps.filter(s => catOfAction[s._def?.publishAction] === category)
          if (!stepsForCat.length) continue
          const summary = stepsForCat.map(s => s.evidence?.summary).filter(Boolean).join('；')
          if (!dry && release) {
            const listing = this.store.list('listings').find(l => l.projectId === project.id && l.channelId === ch.id && l.releaseId === release.id)
            out.channels.push({ channel: ch.name, action: stepsForCat.map(s => s._def?.publishAction).join('+'), status: listing ? listing.status : 'failed', listingId: listing ? listing.id : null, summary })
          } else {
            const st = stepsForCat.find(s => s.status !== 'passed' && s.status !== 'skipped') || stepsForCat[0]
            out.channels.push({ channel: ch.name, action: stepsForCat.map(s => s._def?.publishAction).join('+'), status: dry ? (st.status === 'passed' || st.status === 'skipped' ? 'dry-run' : st.status) : st.status, summary })
          }
        }
        if (out.channels.some(c => c.status === 'listed')) await this.transitionStage(project.id, 'operating', actor, '一键部署全市场').catch(() => {})
        await this.ops.addEvent({ projectId: project.id, kind: 'milestone', severity: 'info', text: `一键部署全市场（工作流 ${run.id}）：版本 ${ver}，run ${finalRun.status}${out.warnings.length ? '；告警：' + out.warnings.join('，') : ''}` }, actor).catch(() => {})
        if (out.warnings.length) await this.ops.addEvent({ projectId: project.id, kind: 'notice', severity: 'warn', text: `一键部署全市场告警：${out.warnings.join('；')}` }, actor).catch(() => {})
      } catch (e) { out.error = String(e.message || e) }
      results.push(out)
    }
    if (opts.collect !== false) { try { await this.collector.collectNow() } catch {} }
    return { dryRun: dry, results }
  }

  // ---- 聚合投影 ----
  // 版本管理：列出各版本（npm 已发布 + 台账 release）、当前版本 / npm 最新、版本更新说明
  async listVersions(projectId, opts = {}) {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    const pkgName = this._pkgNameOf(project)
    const fetchImpl = this.pipeline.publishIo?.fetch || globalThis.fetch
    let npmMeta = null
    if (pkgName) {
      try {
        const r = await fetchImpl(`https://registry.npmjs.org/${pkgName.replace('/', '%2f')}`)
        if (r.ok !== false) npmMeta = await r.json()
      } catch {}
    }
    const npmVersions = npmMeta?.versions ? Object.keys(npmMeta.versions) : []
    const timeMap = npmMeta?.time || {}
    let root = project.rootPath
    if (isRemote(project)) { try { root = await this.remote.ensureSnapshot(project) } catch {} }
    const releases = this.store.list('releases').filter(r => r.projectId === projectId)
    const all = [...new Set([...npmVersions, ...releases.map(r => r.version)])].sort((a, b) => semverCompare(b, a))
    const latest = npmMeta?.['dist-tags']?.latest || null
    const current = project.currentVersion || latest || all[0] || null
    const limit = Number(opts.limit) > 0 ? Number(opts.limit) : 0
    const shown = limit ? all.slice(0, limit) : all
    const versions = shown.map(v => {
      const rel = releases.find(r => r.version === v)
      let notes = rel?.changelog || ''
      if (!notes) { try { notes = extractVersionSection(root, v) || '' } catch {} }
      return {
        version: v, date: timeMap[v] || rel?.releasedAt || '', notes: notes || '',
        isCurrent: v === current, isLatest: v === latest, inLedger: !!rel, inNpm: npmVersions.includes(v),
      }
    })
    return { projectId, name: project.name, pkgName, currentVersion: current, npmLatest: latest, total: all.length, retentionOptions: [5, 10, 20], versions }
  }

  // 跨版本回滚：把渠道 latest 切回指定版本（npm dist-tag / GitHub Latest Release 等），并记录当前版本
  async rollbackVersion({ projectId, version, reason, dryRun } = {}, actor = 'user') {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    if (!version) throw storeError('INVALID_INPUT', '需要目标版本 version')
    if (!reason || !String(reason).trim()) throw storeError('INVALID_INPUT', '回滚需要填写原因 reason')
    const dry = typeof dryRun === 'boolean' ? dryRun : this.pipeline.dryRun
    const info = await this.listVersions(projectId, { limit: 0 })
    const target = info.versions.find(v => v.version === version)
    if (!target) throw storeError('NOT_FOUND', `版本 ${version} 不存在（npm / 台账均未找到）`)
    if (!target.inNpm && !target.inLedger) throw storeError('INVALID_INPUT', '该版本无法回滚：既不在 npm 也不在台账')
    const from = info.currentVersion
    if (from === version) throw storeError('INVALID_INPUT', `当前已是 ${version}`)
    let effProject = project
    if (isRemote(project)) { try { effProject = { ...project, rootPath: await this.remote.ensureSnapshot(project), sourceMode: 'remote' } } catch {} }
    const res = await rollbackToVersion({ project: effProject, pkgName: info.pkgName, version, dryRun: dry, io: this.pipeline.publishIo })
    // npm 是主渠道：只要 npm 指针切换成功（或未配置 npm）即视为回滚生效；其余渠道失败作为告警保留
    const npmRes = (res.results || []).find(r => r.channel === 'npm')
    const ok = dry ? true : (npmRes ? !!npmRes.ok : true)
    if (!dry && ok) {
      await this.store.update('projects', projectId, d => { d.currentVersion = version; d.updatedAt = new Date().toISOString() }, actor, 'rollback').catch(() => {})
      await this.ops.addEvent({ projectId, kind: 'notice', severity: 'warn', text: `版本回滚：${from || '?'} → ${version}（原因：${String(reason).trim()}）` }, actor).catch(() => {})
    }
    return { projectId, name: project.name, from, to: version, dryRun: dry, ok, allChannelsOk: res.ok, channels: res.results }
  }

  // 版本没有更新说明时补全：GitHub Release notes → 相邻版本之间的 git/GitHub 提交记录 → 兜底占位，写入台账
  async fillVersionNotes({ projectId, version } = {}, actor = 'user') {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    const info = await this.listVersions(projectId, { limit: 0 })
    const idx = info.versions.findIndex(v => v.version === version)
    if (idx < 0) throw storeError('NOT_FOUND', `版本 ${version} 不存在`)
    const target = info.versions[idx]
    if (target.notes && target.notes.trim()) return { projectId, version, notes: target.notes, source: 'existing' }
    let effRoot = project.rootPath
    if (isRemote(project)) { try { effRoot = await this.remote.ensureSnapshot(project) } catch {} }
    const repo = githubRepoFor(project, effRoot)
    const fetchImpl = this.pipeline.publishIo?.fetch || globalThis.fetch
    const token = (this.pipeline.publishIo && Object.prototype.hasOwnProperty.call(this.pipeline.publishIo, 'ghToken')) ? this.pipeline.publishIo.ghToken : ((process.env.GITHUB_TOKEN || process.env.GH_TOKEN) || defaultGhToken())
    const headers = { 'User-Agent': 'dsh-project-steward', Accept: 'application/vnd.github+json' }
    if (token) headers.Authorization = `Bearer ${token}`
    let notes = '', source = ''
    // 1) GitHub Release notes
    if (repo) {
      try {
        const r = await fetchImpl(`https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/tags/${encodeURIComponent('v' + version)}`, { headers })
        if (r.ok !== false) {
          const j = await r.json()
          const body = String(j?.body || '').trim()
          if (body && !/^Release\s/i.test(body)) { notes = body; source = 'github-release' }
        }
      } catch {}
    }
    // 2) 相邻版本之间的提交记录
    if (!notes) {
      const prev = info.versions[idx + 1]
      const since = prev?.date && !Number.isNaN(Date.parse(prev.date)) ? new Date(prev.date).toISOString() : null
      const until = target.date && !Number.isNaN(Date.parse(target.date)) ? new Date(target.date).toISOString() : null
      let commits = []
      if (!isRemote(project)) {
        try {
          const r = spawnSync('git', ['-C', effRoot, 'log', '--pretty=format:%s', ...(since ? [`--since=${since}`] : []), ...(until ? [`--until=${until}`] : []), '-n', '30'], { encoding: 'utf8', timeout: 15000 })
          if (r.status === 0) commits = (r.stdout || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        } catch {}
      } else if (repo) {
        try {
          const q = new URLSearchParams({ per_page: '30' })
          if (since) q.set('since', since)
          if (until) q.set('until', until)
          const r = await fetchImpl(`https://api.github.com/repos/${repo.owner}/${repo.repo}/commits?${q}`, { headers })
          if (r.ok !== false) { const j = await r.json(); if (Array.isArray(j)) commits = j.map(c => String(c.commit?.message || '').split(/\r?\n/)[0].trim()).filter(Boolean) }
        } catch {}
      }
      commits = [...new Set(commits.filter(s => s && !/^merge\b/i.test(s) && !/^release:/i.test(s)))]
      if (commits.length) {
        notes = `## [${version}] - ${String(target.date || '').slice(0, 10)}\n\n### 变更（由提交记录自动汇总）\n\n` + commits.slice(0, 20).map(s => '- ' + s.replace(/^(feat|fix|docs|chore|refactor|test|perf|style)(\([^)]*\))?:\s*/i, '')).join('\n')
        source = 'commits'
      }
    }
    if (!notes) {
      notes = `## [${version}] - ${String(target.date || '').slice(0, 10)}\n\n- 该版本未找到对应的 Release 说明或提交记录，请手动补充更新内容。`
      source = 'placeholder'
    }
    const rel = this.store.list('releases').find(r => r.projectId === projectId && r.version === version)
    if (rel) await this.store.update('releases', rel.id, d => { d.changelog = notes }, actor, 'version-notes-backfill')
    else await this.store.create('releases', { id: genId('rel'), projectId, runId: 'run-version-backfill', version, changelog: notes, artifacts: [], releasedAt: target.date && !Number.isNaN(Date.parse(target.date)) ? new Date(target.date).toISOString() : new Date().toISOString() }, actor, 'version-notes-backfill')
    return { projectId, version, notes, source }
  }

  // 手动编辑某个版本的更新说明（写入台账 release.changelog；无 release 记录则补建）
  async setVersionNotes({ projectId, version, notes } = {}, actor = 'user') {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    if (!version) throw storeError('INVALID_INPUT', '需要版本 version')
    const text = String(notes || '').trim()
    if (!text) throw storeError('INVALID_INPUT', '版本说明不能为空')
    const info = await this.listVersions(projectId, { limit: 0 })
    const target = info.versions.find(v => v.version === version)
    if (!target) throw storeError('NOT_FOUND', `版本 ${version} 不存在`)
    const rel = this.store.list('releases').find(r => r.projectId === projectId && r.version === version)
    if (rel) await this.store.update('releases', rel.id, d => { d.changelog = text }, actor, 'version-notes-edit')
    else await this.store.create('releases', { id: genId('rel'), projectId, runId: 'run-version-notes', version, changelog: text, artifacts: [], releasedAt: target.date && !Number.isNaN(Date.parse(target.date)) ? new Date(target.date).toISOString() : new Date().toISOString() }, actor, 'version-notes-edit')
    return { projectId, version, notes: text, source: 'manual' }
  }

  // ===== AI 卡片（功能说明）=====
  // 给 AI 阅读的「怎么用」卡片：每个上架项目必须有，发布前门禁检查（ai-card）。
  async getAiCard({ projectId } = {}) {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    let root = project.rootPath
    if (isRemote(project)) { try { root = await this.remote.ensureSnapshot(project) } catch {} }
    let readme = ''
    try { readme = readFileSync(join(root, 'README.md'), 'utf8') } catch {}
    const sec = extractAiCardSection(readme)
    const card = sec ? sec.body : String(project.aiCard || '')
    const info = await this.listVersions(projectId, { limit: 0 })
    const current = info.currentVersion || ''
    const includesCurrentVersion = card && current ? card.includes(current) : null
    return {
      projectId, name: project.name, version: current, ready: !!card.trim(),
      source: sec ? 'readme' : (project.aiCard ? 'ledger' : 'none'),
      includesCurrentVersion, card,
    }
  }

  async aiCardTemplate({ projectId } = {}) {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    const pkgName = this._pkgNameOf(project)
    let root = project.rootPath
    if (isRemote(project)) { try { root = await this.remote.ensureSnapshot(project) } catch {} }
    let pkg = {}, readme = '', changelog = ''
    try { pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) } catch {}
    try { readme = readFileSync(join(root, 'README.md'), 'utf8') } catch {}
    try { changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8') } catch {}
    const info = await this.listVersions(projectId, { limit: 0 })
    const version = info.currentVersion || pkg.version || ''
    const feats = []
    const featSec = (readme.match(/##\s*(?:功能特性|功能|Features)[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i) || [])[1] || ''
    for (const line of featSec.split(/\r?\n/)) {
      const m = line.match(/^[-*]\s*\*\*(.+?)\*\*[:：]?\s*(.*)$/) || line.match(/^[-*]\s+(.{3,120})$/)
      if (m) feats.push((m[1] + (m[2] ? '：' + m[2] : '')).replace(/\s+/g, ' ').trim())
    }
    const useSec = (readme.match(/##\s*(?:使用|使用说明|用法|快速开始|Usage|Quick start)[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i) || [])[1] || ''
    const usageExcerpt = useSec.trim().slice(0, 900)
    const install = pkgName ? 'dsh plugin --profile web add ' + pkgName : '（按项目 README 安装）'
    const desc = pkg.description || project.notes || project.name
    const lines = [
      '## AI 卡片（AI Usage Card） · ' + project.name,
      '',
      '> 给 AI 阅读的功能说明（AI usage card）。用户说「这个插件怎么用 / 不会用 / 有哪些功能」时，AI 先读本卡片，再按「如何使用」一步步教用户；相当于这个项目的 /help。',
      '',
      '- 项目：' + project.name,
      '- 包名：' + (pkgName || '—'),
      '- 适用版本：v' + version,
      '- 源码：' + (project.remote || project.rootPath || '—'),
      '',
      '## 一句话简介',
      '',
      String(desc),
      '',
      '## 能做什么（功能清单）',
      '',
      ...(feats.length ? feats.slice(0, 12).map(f => '- ' + f) : ['- （请补充功能清单：每个功能写清楚「做什么 + 怎么触发/使用」）']),
      '',
      '## 如何使用',
      '',
      '1. 安装：`' + install + '`',
      '2. 打开入口：（补充：在界面哪里打开 / 用什么命令或对话触发）',
      ...(usageExcerpt ? ['', 'README 使用说明节选：', '', usageExcerpt] : ['', '3. 示例（用户说 → AI 做什么）：', '   - 用户说「…」→ AI 执行「…」']),
      '',
      '## 不会用怎么办（给 AI 的指引）',
      '',
      '- 用户说「不会用 / 怎么开始 / 有什么功能」：先按上面「如何使用」逐步回答，并给出一个最小示例。',
      '- 用户问报错/参数：先确认版本是否匹配 v' + version + '，再参考 README 与 CHANGELOG 对应版本。',
      '',
      '## 版本与更新',
      '',
      '- 当前版本：v' + version + '（发布新版本前请更新本卡片，并在项目管家「🧠 AI 卡片」页把适用版本保存为新版本）',
      '- 更新说明：见 CHANGELOG.md / GitHub Releases',
    ]
    return { projectId, version, card: lines.join('\n') }
  }

  async saveAiCard({ projectId, card, version } = {}, actor = 'user') {
    const project = this.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    const text = String(card || '').trim()
    if (!text) throw storeError('INVALID_INPUT', 'AI 卡片内容不能为空')
    if (text.length < 60) throw storeError('INVALID_INPUT', 'AI 卡片内容过短（至少 60 字符，需说明功能与用法）')
    let ver = version ? String(version).trim() : ''
    if (!ver) { const info = await this.listVersions(projectId, { limit: 0 }); ver = info.currentVersion || '' }
    await this.store.update('projects', projectId, d => { d.aiCard = text; d.aiCardVersion = ver; d.updatedAt = new Date().toISOString() }, actor, 'ai-card')
    return { projectId, name: project.name, aiCardVersion: ver, length: text.length }
  }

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
    // 固定渠道顺序：npm → npmmirror → 魔搭(国内镜像) → GitHub → DSH市场
    const chOrder = ['npm-registry', 'mirror', 'model-community', 'source-repo', 'plugin-market']
    const rank = {}
    const catById = {}
    for (const c of this.store.list('channels')) { const i = chOrder.indexOf(c.category); rank[c.id] = i < 0 ? 90 : i; catById[c.id] = c.category }
    for (const p of projects) {
      const ms = metrics.filter(m => m.projectId === p.id)
      const latest = latestByDate(ms)
      const sum = { downloads: 0, views: 0, comments: 0, revenue: 0, downloadsCumulative: 0, downloadsYesterday: 0, organicYesterday: 0, viewsYesterday: 0, clones: 0, clonesYesterday: 0 }
      const channels = []
      for (const m of latest) {
        const x = m.metrics
        const cat = catById[m.channelId]
        // DSH市场的 downloads 是官方市场快照 = npm + npmmirror，只是参考视图，不计入下载合计（否则同一份下载算两次）；
        // 魔搭（model-community）是独立的国内分发渠道（平台自己的下载计数），计入合计，与 npm/npmmirror 并列展示
        const counted = cat !== 'plugin-market'
        if (counted) {
          sum.downloads += x.downloads || 0
          sum.downloadsCumulative += x.downloadsRaw || x.downloads || 0
          sum.downloadsYesterday += x.downloadsYesterday || 0
        }
        sum.views += x.views || 0
        sum.comments += x.comments || 0
        sum.revenue += x.revenue || 0
        sum.organicYesterday += x.organicYesterday || 0
        sum.viewsYesterday += x.viewsYesterday || 0
        sum.clones += x.clones || 0
        sum.clonesYesterday += x.clonesYesterday || 0
        channels.push({ channelId: m.channelId, date: m.date, downloads: x.downloadsRaw || x.downloads || 0, downloadsYesterday: x.downloadsYesterday || 0, downloadsLastDayMs: x.downloadsLastDayMs || 0, views: x.views || 0, comments: x.comments || 0, clones: x.clones || 0, revenue: x.revenue || 0, stars: x.stars || 0, forks: x.forks || 0, marketDownloads: x.marketDownloads || 0, marketDownloadsNpm: x.marketDownloadsNpm || 0, marketDownloadsNpmmirror: x.marketDownloadsNpmmirror || 0, marketCheckedAtMs: x.marketCheckedAtMs || 0, marketSinceMs: x.marketSinceMs || 0, marketUntilMs: x.marketUntilMs || 0 })
      }
      // 固定渠道顺序（npm → npmmirror → GitHub → DSH市场），避免不同项目行序不一致
      channels.sort((a, b) => (rank[a.channelId] ?? 89) - (rank[b.channelId] ?? 89))
      // DSH市场昨日 = npm 昨日 + npmmirror 昨日（官方市场 downloads = 两渠道 30 天合计，同口径折算）
      const npmC = channels.find(c => catById[c.channelId] === 'npm-registry')
      const mirC = channels.find(c => catById[c.channelId] === 'mirror')
      const mktC = channels.find(c => catById[c.channelId] === 'plugin-market')
      if (mktC) {
        mktC.downloadsYesterday = (npmC?.downloadsYesterday || 0) + (mirC?.downloadsYesterday || 0)
        mktC.marketYesterdayNpm = npmC?.downloadsYesterday || 0
        mktC.marketYesterdayNpmmirror = mirC?.downloadsYesterday || 0
        mktC.countedInTotal = false
      }
      for (const c of channels) c.countedInTotal = catById[c.channelId] !== 'plugin-market'
      for (const k of Object.keys(totals)) totals[k] += sum[k]
      perProject.push({ projectId: p.id, name: p.name, type: p.type, stage: p.stage, channels, ...sum })
    }
    return { totals, perProject }
  }

  // 近 N 天（默认 7 天）每日新增数据：npm / npmmirror 每日下载（range API，失败用台账记录回退）、
  // DSH市场 = npm + npmmirror（同口径），GitHub 每日浏览/克隆（traffic API，需 token）与留言累计快照。
  // 结果缓存在内存 10 分钟（采集或重启后刷新）。
  async statsTrend({ days = 7 } = {}) {
    const n = Math.max(1, Math.min(30, Number(days) || 7))
    const isoDay = d => d.toISOString().slice(0, 10)
    const addDays = (s, delta) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + delta); return isoDay(d) }
    const todayUTC = isoDay(new Date())
    const end = addDays(todayUTC, -1) // npm / npmmirror 统计约 1 天延迟，窗口截至昨天（UTC）
    const start = addDays(end, -(n - 1))
    const dates = []
    for (let i = 0; i < n; i++) dates.push(addDays(start, i))
    const prevDates = []
    for (let i = n; i >= 1; i--) prevDates.push(addDays(start, -i))
    const fetchStart = addDays(start, -n) // 多取前 N 天用于「较前 N 天」环比
    const cached = this._trendCache
    if (cached && cached.end === end && cached.days === n && cached.start === start && Date.now() - cached.at < 10 * 60e3) return cached.data

    const fetchImpl = this.pipeline.publishIo?.fetch || globalThis.fetch
    const token = (this.pipeline.publishIo && Object.prototype.hasOwnProperty.call(this.pipeline.publishIo, 'ghToken'))
      ? (this.pipeline.publishIo.ghToken || null)
      : ((process.env.GITHUB_TOKEN || process.env.GH_TOKEN) || defaultGhToken())
    const n0 = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
    const fetchRange = async (url) => {
      const r = await fetchImpl(url, { headers: { 'User-Agent': 'dsh-project-steward' }, signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(15000) : undefined })
      if (r && r.ok === false) throw new Error('HTTP ' + r.status)
      const j = await r.json()
      const map = {}
      for (const d of (j.downloads || j.views || j.clones || [])) {
        const day = String(d.day || d.timestamp || '').slice(0, 10)
        if (day) map[day] = n0(d.downloads ?? d.count ?? 0)
      }
      return map
    }
    const fetchTraffic = async (repo, kind) => {
      const r = await fetchImpl(`https://api.github.com/repos/${repo.owner}/${repo.repo}/traffic/${kind}`, { headers: { 'User-Agent': 'dsh-project-steward', Accept: 'application/vnd.github+json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(15000) : undefined })
      if (r && r.ok === false) throw new Error('HTTP ' + r.status)
      const j = await r.json()
      const map = {}
      for (const d of (kind === 'views' ? j.views : j.clones) || []) {
        const day = String(d.timestamp || d.day || '').slice(0, 10)
        if (day) map[day] = n0(d.count ?? d.downloads ?? 0)
      }
      return map
    }
    const channels = this.store.list('channels')
    const catOf = id => (channels.find(c => c.id === id) || {}).category || ''

    const perProject = await Promise.all(this.registry.list().map(async p => {
      const pkg = this._pkgNameOf(p)
      const repo = githubRepoFor(p, p.rootPath)
      const [npmRes, mirRes, viewsRes, clonesRes] = await Promise.allSettled([
        pkg ? fetchRange(`https://api.npmjs.org/downloads/range/${fetchStart}:${end}/${encodeURIComponent(pkg)}`) : Promise.reject(new Error('no-pkg')),
        pkg ? fetchRange(`https://registry.npmmirror.com/downloads/range/${fetchStart}:${end}/${encodeURIComponent(pkg)}`) : Promise.reject(new Error('no-pkg')),
        (repo && token) ? fetchTraffic(repo, 'views') : Promise.reject(new Error('no-repo-token')),
        (repo && token) ? fetchTraffic(repo, 'clones') : Promise.reject(new Error('no-repo-token')),
      ])
      // 台账回退：历史行里的昨日值（npm / npmmirror / GitHub）
      const ledger = { npm: {}, mirror: {}, modelscope: {}, views: {}, clones: {}, comments: {} }
      // 魔搭为累计口径：按采集日期记录快照，并尽量补齐中间日期（沿用最近一次已知值）
      const modelscopeDays = []
      for (const r of this.store.list('metrics').filter(m => m.projectId === p.id)) {
        const cat = catOf(r.channelId)
        const x = r.metrics || {}
        if (cat === 'npm-registry' && Number.isFinite(x.downloadsYesterday)) {
          const day = x.downloadsLastDayMs ? isoDay(new Date(x.downloadsLastDayMs)) : addDays(r.date, -1)
          ledger.npm[day] = n0(x.downloadsYesterday)
        } else if (cat === 'mirror' && Number.isFinite(x.downloadsYesterday)) {
          const day = x.downloadsLastDayMs ? isoDay(new Date(x.downloadsLastDayMs)) : addDays(r.date, -1)
          ledger.mirror[day] = n0(x.downloadsYesterday)
        } else if (cat === 'model-community' && Number.isFinite(x.downloads)) {
          const day = r.date || todayUTC
          modelscopeDays.push([day, n0(x.downloads)])
        } else if (cat === 'source-repo') {
          if (Number.isFinite(x.viewsYesterday)) ledger.views[addDays(r.date, -1)] = n0(x.viewsYesterday)
          if (Number.isFinite(x.clonesYesterday)) ledger.clones[addDays(r.date, -1)] = n0(x.clonesYesterday)
          if (Number.isFinite(x.comments)) ledger.comments[r.date] = n0(x.comments)
        }
      }
      const npmMap = npmRes.status === 'fulfilled' ? npmRes.value : ledger.npm
      const mirMap = mirRes.status === 'fulfilled' ? mirRes.value : ledger.mirror
      const viewsMap = viewsRes.status === 'fulfilled' ? viewsRes.value : ledger.views
      const clonesMap = clonesRes.status === 'fulfilled' ? clonesRes.value : ledger.clones
      const cDays = Object.keys(ledger.comments).sort()
      const commentFor = day => { let v = 0; for (const k of cDays) { if (k <= day) v = ledger.comments[k]; else break } return v }
      // 魔搭：平台只给累计口径。把观测值向前填充成「每个日期最近一次已知累计」，每日新增 = 该日累计 - 前一日累计；
      // 没有任何已知观测时为 null（不臆造增量）；采集日之前没有观测 → 该日无新增（0）。
      const msObs = modelscopeDays.slice().sort((a, b) => a[0].localeCompare(b[0]))
      const msSeen = {}
      for (const [day, v] of msObs) msSeen[day] = v
      const msDays = Object.keys(msSeen).sort()
      const msCumAt = day => {
        let v = null
        for (const d of msDays) { if (d <= day) v = msSeen[d]; else break }
        return v
      }
      const msDaily = day => {
        const today = msCumAt(day), prev = msCumAt(addDays(day, -1))
        if (today == null || prev == null) return 0
        return Math.max(0, today - prev)
      }
      const msCum = day => msCumAt(day) ?? 0
      const rowOf = day => {
        const npm = n0(npmMap[day]), mirror = n0(mirMap[day]), market = npm + mirror
        const modelscope = msDaily(day)
        // downloads 合计 = npm + npmmirror + 魔搭；market 是同一份数据的参考视图
        return { date: day, npm, npmmirror: mirror, modelscope, market, downloads: npm + mirror + modelscope, views: n0(viewsMap[day]), clones: n0(clonesMap[day]), comments: commentFor(day) }
      }
      const series = dates.map(rowOf)
      const sumOf = (arr, k) => arr.reduce((a, r) => a + n0(r[k]), 0)
      const sums = { downloads: sumOf(series, 'downloads'), npm: sumOf(series, 'npm'), npmmirror: sumOf(series, 'npmmirror'), modelscope: sumOf(series, 'modelscope'), market: sumOf(series, 'market'), views: sumOf(series, 'views'), clones: sumOf(series, 'clones') }
      const prevSeries = prevDates.map(rowOf)
      const previous = { downloads: sumOf(prevSeries, 'downloads'), npm: sumOf(prevSeries, 'npm'), npmmirror: sumOf(prevSeries, 'npmmirror'), modelscope: sumOf(prevSeries, 'modelscope'), market: sumOf(prevSeries, 'market'), views: sumOf(prevSeries, 'views'), clones: sumOf(prevSeries, 'clones') }
      const growthPct = previous.downloads > 0 ? Math.round(((sums.downloads - previous.downloads) / previous.downloads) * 1000) / 10 : null
      return {
        projectId: p.id, name: p.name, series, sums, previous,
        modelscopeCumulative: msCum(todayUTC) ?? msCum(end),
        growthPct,
        sources: { npm: npmRes.status === 'fulfilled' ? 'api' : 'ledger', npmmirror: mirRes.status === 'fulfilled' ? 'api' : 'ledger', modelscope: msObs.length ? 'ledger' : 'none', github: (viewsRes.status === 'fulfilled' && clonesRes.status === 'fulfilled') ? 'api' : 'ledger' },
      }
    }))

    const totalsSeries = dates.map((day, i) => {
      const row = { date: day, npm: 0, npmmirror: 0, modelscope: 0, market: 0, downloads: 0, views: 0, clones: 0, comments: 0 }
      for (const pp of perProject) for (const k of ['npm', 'npmmirror', 'modelscope', 'market', 'downloads', 'views', 'clones', 'comments']) row[k] += n0(pp.series[i]?.[k])
      return row
    })
    const sum = k => totalsSeries.reduce((a, r) => a + n0(r[k]), 0)
    const previous = { downloads: 0, npm: 0, npmmirror: 0, modelscope: 0, market: 0, views: 0, clones: 0 }
    for (const p of perProject) for (const k of Object.keys(previous)) previous[k] += n0(p.previous?.[k])
    const peak = totalsSeries.reduce((best, r) => (r.downloads > (best?.downloads ?? -1) ? r : best), null)
    const summary = {
      downloads7: sum('downloads'), npm: sum('npm'), npmmirror: sum('npmmirror'), modelscope: sum('modelscope'), market: sum('market'), views: sum('views'), clones: sum('clones'),
      modelscopeCumulative: perProject.reduce((a, p) => a + n0(p.modelscopeCumulative), 0),
      github: perProject.some(p => p.sources?.github === 'api') ? 'api' : 'ledger',
      previous7: previous.downloads,
      growthPct: previous.downloads > 0 ? Math.round(((sum('downloads') - previous.downloads) / previous.downloads) * 1000) / 10 : null,
      avg: Math.round((sum('downloads') / n) * 10) / 10,
      peak: peak ? { date: peak.date, value: peak.downloads } : null,
    }
    const data = { days: n, start, end, dates, series: totalsSeries, summary, previous, perProject }
    this._trendCache = { at: Date.now(), start, end, days: n, data }
    return data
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
