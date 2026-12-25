// M3 · Pipeline：run 状态机 + 执行器 + 闸门 + 阻断（03§7.2 / 07 M3）。
// 全自动 R8：G2 默认放行；G4（豁免/取消）需显式 reason；readOnly 硬拒绝。
import { RunStatus, StepStatus } from './schemas.js'
import { genId, storeError } from './store.js'
import { runChecker } from './checkers/index.js'
import { templateFor } from './templates.js'
import { executePublish } from './publish/index.js'
import { isRemote } from './remote.js'
import { extractVersionSection } from './changelog.js'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const now = () => new Date().toISOString()
const ALLOWED_STAGE = ['developing', 'releasing', 'operating']
const DONE_STEP = ['passed', 'skipped', 'waived']

function defaultRunCmd(command, cwd) {
  try {
    const r = spawnSync(command, { cwd, encoding: 'utf8', timeout: 600000, shell: true })
    return { code: r.status ?? 1, out: ((r.stdout || '') + (r.stderr || '')).slice(-4096) }
  } catch (e) { return { code: 1, out: String(e.message || e) } }
}

export class Pipeline {
  constructor(service, opts = {}) {
    this.service = service
    this.store = service.store
    this.dryRun = opts.dryRun ?? true
    this.confirmGates = opts.confirmGates ?? false
    this.io = opts.io
    this.publishIo = opts.publishIo
    this.runCmd = opts.runCmd || defaultRunCmd
  }

  _emit(e) { this.service._broadcast(e) }
  getRun(id) { return this.store.readRun(id) }
  listRuns(projectId) { const r = this.store.listRuns(); return projectId ? r.filter(x => x.projectId === projectId) : r }

  _latestVersion(projectId) {
    const rels = this.store.list('releases').filter(r => r.projectId === projectId)
    if (!rels.length) return null
    return rels.map(r => r.version).sort(semverCompare).pop()
  }

  // 远程-only 项目的默认版本 = 快照 package.json 的 version（没有本地源码可 bump）
  async _snapshotVersion(project) {
    if (!isRemote(project)) return null
    try {
      const root = await this.service.remote.ensureSnapshot(project)
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      return pkg && pkg.version ? String(pkg.version) : null
    } catch { return null }
  }

  async startRun({ projectId, version, templateId, allowRegression, reason, dryRun }, actor = 'agent') {
    const project = this.service.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    if (!ALLOWED_STAGE.includes(project.stage)) throw storeError('ILLEGAL_STAGE', `项目阶段 ${project.stage} 不允许发起发布`)
    if (this.listRuns(projectId).some(r => r.status === 'running' || r.status === 'blocked')) throw storeError('RUN_IN_PROGRESS', '已有进行中的 run')
    // 版本：缺省自动 bump patch（R21）
    const latest = this._latestVersion(projectId)
    let ver = version
    if (!ver) ver = (await this._snapshotVersion(project)) || (latest ? bumpPatch(latest) : '0.1.0')
    if (latest && semverCompare(ver, latest) <= 0 && !allowRegression) throw storeError('VERSION_REGRESSION', `版本 ${ver} 不高于最近 ${latest}（需 allowRegression+reason）`)
    if (latest && semverCompare(ver, latest) <= 0 && allowRegression && !reason) throw storeError('INVALID_INPUT', '版本倒退豁免需 reason')
    const tpl = (templateId && this.store.get('templates', templateId)) || templateFor(project.type, this.store.list('templates'))
    if (!tpl) throw storeError('NOT_FOUND', `无 ${project.type} 类型模板`)
    const run = {
      id: genId('run'), projectId, version: ver, templateId: tpl.id, status: 'running',
      steps: tpl.steps.map(sd => ({ name: sd.name, kind: sd.kind, status: 'pending', _def: sd })),
      startedAt: now(), ...(typeof dryRun === 'boolean' ? { dryRun } : {}),
    }
    this.store.writeRun(run)
    await this.service.transitionStage(projectId, 'releasing', actor, 'startRun').catch(() => {})
    this._emit({ type: 'steward/changed', entity: 'run', entityId: run.id, action: 'start' })
    return run
  }

  async executeStep(runId, stepName, { confirm } = {}, actor = 'agent') {
    const run = this.store.readRun(runId)
    if (!run) throw storeError('NOT_FOUND', `run ${runId} 不存在`)
    if (run.status === 'done' || run.status === 'cancelled') throw storeError('ILLEGAL_TRANSITION', `run 已 ${run.status}`)
    const step = run.steps.find(s => s.name === stepName)
    if (!step) throw storeError('NOT_FOUND', `步骤 ${stepName} 不存在`)
    const def = step._def || {}
    const project = this.service.getProject(run.projectId)
    const channel = this._channelFor(def)
    step.status = 'running'; step.startedAt = now()

    // 远程-only 项目：拉取源快照（GitHub 仓库 / npm 包），检查与发布基于快照执行；
    // 无本地工作区的步骤（cli 构建/测试、git-clean、artifact-exists）在远程模式下跳过；
    // 对外发布步骤照常执行（npm-publish/mirror-verify/github-release/market-pr…）。
    let effProject = project
    if (isRemote(project)) {
      const root = await this.service.remote.ensureSnapshot(project)
      effProject = { ...project, rootPath: root, sourceMode: 'remote' }
    }
    const skipReason = isRemote(project) && (
      step.kind === 'cli' ? '远程仓库模式：不执行本地构建/测试命令（无本地工作区与依赖）'
      : step.kind === 'auto-check' && ['git-clean', 'artifact-exists'].includes(def.checker) ? `远程仓库模式：${def.checker} 检查不适用（无本地工作区/构建产物）`
      : null)
    if (skipReason) {
      step.status = 'skipped'
      step.evidence = { kind: 'check', summary: skipReason, exitCode: 0, at: now() }
      step.finishedAt = now()
      this._unblockIfClear(run)
      await this._maybeComplete(run, actor)
      this.store.writeRun(run)
      return step
    }

    let evidence
    if (step.kind === 'auto-check') {
      evidence = runChecker(def.checker, effProject, run, this.io)
      step.status = evidence.exitCode === 0 ? 'passed' : 'failed'
    } else if (step.kind === 'cli') {
      if (this.confirmGates && !confirm) { step.status = 'pending'; throw storeError('CONFIRM_REQUIRED', `cli 步骤需 confirm：${def.command}`) }
      const cmd = (def.command || '').replace(/\{root\}/g, effProject.rootPath).replace(/\{version\}/g, run.version)
      const r = this.runCmd(cmd, effProject.rootPath)
      evidence = { kind: 'command', summary: `cli ${r.code === 0 ? '成功' : '失败'}：${cmd}`, exitCode: r.code, outputTail: r.out, command: cmd, at: now() }
      step.status = r.code === 0 ? 'passed' : 'failed'
    } else if (step.kind === 'auto-publish') {
      if (this.confirmGates && !confirm) { step.status = 'pending'; throw storeError('CONFIRM_REQUIRED', `发布步骤需 confirm：${def.publishAction}`) }
      if (def.publishAction === 'market-pr' && def.mode === 'ensure') {
        // 一键部署工作流：市场已收录 → 直接确认；收录 PR 审核中 → 提交中；都没有才走 market-pr
        evidence = await this.service._marketEvidence({ project, effProject, channel, version: run.version, fetchImpl: (this.publishIo?.fetch || globalThis.fetch), dry: run.dryRun ?? this.dryRun, io: this.publishIo })
      } else {
        evidence = await executePublish(def.publishAction, { project: effProject, run, channel, dryRun: run.dryRun ?? this.dryRun, io: this.publishIo })
      }
      if (evidence.code === 'ILLEGAL_ON_PROTECTED') { step.status = 'failed'; step.evidence = evidence; this._block(run, step); this.store.writeRun(run); throw storeError('ILLEGAL_ON_PROTECTED', evidence.summary) }
      step.status = evidence.skipped ? 'skipped' : (evidence.exitCode === 0 ? 'passed' : 'failed')
    } else if (step.kind === 'manual') {
      step.evidence = { kind: 'manual', summary: def.guide || '等待人工回填', at: now() }
      this.store.writeRun(run)
      return step // running，等 completeManualStep
    }
    step.evidence = evidence
    step.finishedAt = now()
    if (step.status === 'failed' && def.blocking !== false) this._block(run, step)
    else { this._unblockIfClear(run); await this._maybeComplete(run, actor) }
    this.store.writeRun(run)
    return step
  }

  // 修复：步骤曾 failed 阻断 run 后重跑通过，run 不应滞留 blocked
  _unblockIfClear(run) {
    if (run.status === 'blocked' && !run.steps.some(s => s.status === 'failed')) run.status = 'running'
  }

  async completeManualStep(runId, stepName, result, note, actor = 'user') {
    const run = this.store.readRun(runId)
    if (!run) throw storeError('NOT_FOUND', `run ${runId} 不存在`)
    const step = run.steps.find(s => s.name === stepName)
    if (!step || step.kind !== 'manual') throw storeError('INVALID_INPUT', '非 manual 步骤')
    step.status = result === 'passed' ? 'passed' : 'failed'
    step.evidence = { kind: 'manual', summary: note || (result === 'passed' ? '人工完成' : '人工失败'), at: now() }
    step.finishedAt = now()
    if (step.status === 'failed' && (step._def?.blocking !== false)) this._block(run, step)
    else { this._unblockIfClear(run); await this._maybeComplete(run, actor) }
    this.store.writeRun(run)
    return step
  }

  async waiveStep(runId, stepName, reason, actor = 'user') {
    if (!reason) throw storeError('INVALID_INPUT', '豁免需 reason（G4）')
    const run = this.store.readRun(runId)
    if (!run) throw storeError('NOT_FOUND', `run ${runId} 不存在`)
    const step = run.steps.find(s => s.name === stepName)
    if (!step) throw storeError('NOT_FOUND', `步骤 ${stepName} 不存在`)
    if (step._def?.waivable === false) throw storeError('ILLEGAL_TRANSITION', '该步骤不可豁免')
    step.status = 'waived'; step.waiveReason = reason; step.finishedAt = now()
    if (run.status === 'blocked' && !run.steps.some(s => s.status === 'failed')) run.status = 'running'
    await this._maybeComplete(run, actor)
    this.store.writeRun(run)
    this._emit({ type: 'steward/changed', entity: 'run', entityId: runId, action: 'waive', reason })
    return step
  }

  async cancelRun(runId, reason, actor = 'user') {
    if (!reason) throw storeError('INVALID_INPUT', '取消需 reason')
    const run = this.store.readRun(runId)
    if (!run) throw storeError('NOT_FOUND', `run ${runId} 不存在`)
    run.status = 'cancelled'; run.cancelReason = reason; run.finishedAt = now()
    this.store.writeRun(run)
    await this.service.transitionStage(run.projectId, 'developing', actor, 'run cancelled').catch(() => {})
    return run
  }

  _channelFor(def) {
    const cat = def.publishAction ? (publishCategory(def.publishAction)) : null
    if (!cat) return null
    return this.store.list('channels').find(c => c.category === cat) || null
  }

  _block(run, step) {
    run.status = 'blocked'
    this._emit({ type: 'steward/run-blocked', runId: run.id, projectId: run.projectId, stepName: step.name })
  }

  async _maybeComplete(run, actor) {
    if (run.status === 'blocked') return
    const TERMINAL_STEP = ['passed', 'skipped', 'waived', 'failed']
    if (!run.steps.every(s => TERMINAL_STEP.includes(s.status))) return
    run.status = 'done'; run.finishedAt = now()
    const project = this.service.getProject(run.projectId)
    let effProject = project
    if (isRemote(project)) {
      try { effProject = { ...project, rootPath: await this.service.remote.ensureSnapshot(project), sourceMode: 'remote' } } catch { /* 快照不可用时按原 rootPath 提取 */ }
    }
    const files = run.steps.flatMap(s => s.evidence?.files || [])
    const changelog = extractChangelog(effProject, run.version)
    let createdRelease = this.store.list('releases').find(r => r.projectId === run.projectId && r.version === run.version)
    if (createdRelease) {
      if (changelog && createdRelease.changelog !== changelog) {
        await this.store.update('releases', createdRelease.id, d => { d.changelog = changelog }, actor, 'release-changelog').catch(() => {})
        createdRelease = { ...createdRelease, changelog }
      }
    } else {
      const release = {
        id: genId('rel'), projectId: run.projectId, runId: run.id, version: run.version,
        changelog, artifacts: files.map(p => ({ path: p })), releasedAt: now(),
      }
      createdRelease = await this.store.create('releases', release, actor, 'release')
    }
    // 记录当前版本（供版本管理 / 回滚使用）
    await this.store.update('projects', run.projectId, d => { d.currentVersion = run.version; d.lastReleaseAt = now(); d.updatedAt = now() }, actor, 'release-current').catch(() => {})
    // 一键上架：发布成功的 auto-publish 动作自动建/迁移 listing（draft→submitted→listed）
    await this._autoList(run, createdRelease, effProject, project, actor).catch(() => {})
    await this.service.transitionStage(run.projectId, 'operating', actor, 'run done').catch(() => {})
    this._emit({ type: 'steward/run-finished', runId: run.id, projectId: run.projectId, status: 'done', version: run.version })
  }

  // 发布完成后按 auto-publish 步骤的 evidence 自动上架对应渠道：
  //   evidence.published → 直接 listed（npm/GitHub/镜像等平台即时生效的渠道）
  //   evidence.submitted → submitted（市场 PR 等需要平台审核的渠道，留在"审核中"）
  //   dry-run / skipped 无 published 标记 → 不产生上架记录
  async _autoList(run, release, effProject, project, actor) {
    const results = []
    for (const step of run.steps) {
      if (step.kind !== 'auto-publish') continue
      const evd = step.evidence || {}
      if (!evd.published && !evd.submitted) continue
      const def = step._def || {}
      const channel = this._channelFor(def)
      if (!channel) continue
      try {
        const r = await this.service.listing.autoListFromPublish({
          project, channel, release, action: def.publishAction, evidence: evd, rootPath: effProject.rootPath, actor,
        })
        results.push({ channelId: channel.id, action: def.publishAction, ...r })
      } catch (e) {
        results.push({ channelId: channel.id, action: def.publishAction, error: String(e.message || e) })
      }
    }
    if (results.length) this._emit({ type: 'steward/auto-listing', runId: run.id, results })
    return results
  }
}

function publishCategory(action) {
  const map = { 'npm-publish': 'npm-registry', 'mirror-verify': 'mirror', 'modelscope-sync': 'model-community', 'github-push': 'source-repo', 'github-release': 'source-repo', 'market-pr': 'plugin-market', 'itch-butler': 'game-store', 'docker-push': 'container-registry', 'web-deploy': 'web-deploy' }
  return map[action]
}
function extractChangelog(project, version) {
  const sec = extractVersionSection(project.rootPath, version)
  if (sec) return sec.slice(0, 3000)
  try {
    const cl = readFileSync(join(project.rootPath, 'CHANGELOG.md'), 'utf8')
    return cl.slice(0, 500).trim() || `release ${version}`
  } catch { return `release ${version}` }
}
export function semverCompare(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0) }
  return 0
}
export function bumpPatch(v) {
  const p = String(v).split('.').map(n => parseInt(n, 10) || 0)
  while (p.length < 3) p.push(0)
  p[2] += 1
  return p.join('.')
}
