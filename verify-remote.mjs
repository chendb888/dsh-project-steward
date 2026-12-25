// 远程-only 模式独立验证（不触碰真实台账）：临时 dataDir + dryRun；含 npm 源快照、远程发布与一键上架（listing 自动迁移）。
import { StewardService } from './src/service.js'
import { isRemote, parseGitHubRepo, parseNpmSource, sameProjectIdentity } from './src/remote.js'
import { adapters as collectors } from './src/collectors/index.js'
import { deriveMeta } from './src/collector-sched.js'
import { discoverCompetitors } from './src/market/discover.js'
import { executePublish } from './src/publish/index.js'
import { rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dataDir = join(tmpdir(), `steward-verify-${Date.now()}`)
let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1. parseGitHubRepo
check('parse .git 后缀', JSON.stringify(parseGitHubRepo('https://github.com/a/b.git')) === '{"owner":"a","repo":"b"}')
check('parse 普通 URL', parseGitHubRepo('https://github.com/a/b')?.repo === 'b')
check('非 GitHub → null', parseGitHubRepo('https://gitee.com/a/b') === null)

// 1b. parseNpmSource
check('npm 普通包', parseNpmSource('https://www.npmjs.com/package/is-number')?.name === 'is-number')
check('npm scoped 包', parseNpmSource('https://www.npmjs.com/package/@chendb888/dsh-project-steward')?.name === '@chendb888/dsh-project-steward')
check('npm 版本 URL', parseNpmSource('https://www.npmjs.com/package/is-number/v/7.0.0')?.version === '7.0.0')
check('registry URL', parseNpmSource('https://registry.npmjs.org/@chendb888/dsh-project-steward')?.name === '@chendb888/dsh-project-steward')
check('非 npm URL → null', parseNpmSource('https://example.com/package/x') === null)

// 1c. 跨渠道身份去重
const idNpm = { name: '@chendb888/dsh-project-steward', rootPath: 'https://www.npmjs.com/package/@chendb888/dsh-project-steward', remote: 'https://www.npmjs.com/package/@chendb888/dsh-project-steward' }
const idLocal = { name: '@chendb888/dsh-project-steward（本地源码）', rootPath: 'E:\\dsh-project-steward', remote: 'https://github.com/chendb888/dsh-project-steward' }
const idGh = { name: 'chendb888/dsh-project-steward', rootPath: 'https://github.com/chendb888/dsh-project-steward', remote: 'https://github.com/chendb888/dsh-project-steward' }
const idOther = { name: 'chendb888/dsh-project-board', rootPath: 'https://github.com/chendb888/dsh-project-board' }
check('同一插件 npm 源 ↔ 本地克隆 判为同一项目', sameProjectIdentity(idNpm, idLocal))
check('同一插件 GitHub 源 ↔ 本地克隆 判为同一项目', sameProjectIdentity(idGh, idLocal))
check('不同插件不判为同一项目', !sameProjectIdentity(idNpm, idOther))

const svc = new StewardService({ dataDir, dryRun: true })

// 2. 注册：仅 remote URL（rootPath 省略）
const p1 = await svc.registerProject({ name: 'verify-remote-a', remote: 'https://github.com/octocat/Hello-World', type: 'dsh-plugin' }, 'verify')
check('remote-only 注册成功', !!p1?.id)
check('sourceMode=remote', p1.sourceMode === 'remote', `got ${p1.sourceMode}`)
check('isRemote 判定', isRemote(p1))
check('无 rootPath/remote 报错', await svc.registerProject({ name: 'x', type: 'dsh-plugin' }, 'verify').then(() => false, e => e.code === 'INVALID_INPUT'))

// 3. 注册：rootPath=URL（旧数据兼容）
const p2 = await svc.registerProject({ name: 'verify-remote-b', rootPath: 'https://github.com/chendb888/dsh-project-steward', type: 'dsh-plugin' }, 'verify')
check('URL rootPath → sourceMode=remote', p2.sourceMode === 'remote')
const dupErr = await svc.registerProject({ name: 'steward-dup', rootPath: 'https://www.npmjs.com/package/@chendb888/dsh-project-steward', type: 'dsh-plugin' }, 'verify').then(() => null, e => e)
check('跨渠道重复登记被拒（npm URL vs 已登记 GitHub 源）', dupErr?.code === 'DUPLICATE', dupErr?.code)

// 4. GitHub 快照拉取
const root = await svc.remote.ensureSnapshot(p2)
check('GitHub 快照根目录存在', root.includes('src-root'))
check('快照含 package.json', existsSync(join(root, 'package.json')))
check('快照含 README', existsSync(join(root, 'README.md')))
const root2 = await svc.remote.ensureSnapshot(p2)
check('缓存复用同一路径', root2 === root)

// 5. npm 源：登记 + tarball 快照
const pNpm = await svc.registerProject({ name: 'verify-npm-src', rootPath: 'https://www.npmjs.com/package/is-number', type: 'research' }, 'verify')
check('npm URL → sourceMode=remote', pNpm.sourceMode === 'remote')
const npmRoot = await svc.remote.ensureSnapshot(pNpm)
check('npm 快照根目录存在', npmRoot.includes('src-root'))
const npmPkg = JSON.parse(readFileSync(join(npmRoot, 'package.json'), 'utf8'))
check('npm 快照含 package.json 且版本可读', /^\d+\.\d+\.\d+/.test(npmPkg.version || ''), npmPkg.version)
check('npm 快照内容来自 tarball（有 index.js）', existsSync(join(npmRoot, 'index.js')))
const npmRoot2 = await svc.remote.ensureSnapshot(pNpm)
check('npm 快照缓存复用', npmRoot2 === npmRoot)

// 6. 端到端 run（dry-run）：远程跳过项 + 检查项 + auto-publish dry-run 通过
const pkgSnap = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const ver = pkgSnap.version
check('快照版本可读', /^\d+\.\d+\.\d+$/.test(ver), ver)
const run = await svc.pipeline.startRun({ projectId: p2.id, version: ver, allowRegression: true, reason: 'verify' }, 'verify')
check('run 启动', run.status === 'running' && run.steps.length === 14)
const expectSkip = new Set(['git-clean', 'build', 'test'])
const expectDryPublish = ['npm-publish', 'mirror-verify', 'modelscope-sync', 'github-push', 'market-pr']
for (const st of run.steps) {
  try { await svc.pipeline.executeStep(run.id, st.name, { confirm: true }) } catch (e) { console.log(`  step ${st.name} threw: ${e.code} ${e.message}`) }
}
// project-intro 是 manual 步骤：AI 按 SKILL steward-project-intro 完成项目介绍后回填，run 才能完成
const piBefore = svc.pipeline.getRun(run.id).steps.find(s => s.name === 'project-intro')
check('project-intro 是 manual 步骤（等待 AI 按 SKILL 执行）', piBefore?.kind === 'manual' && piBefore?.status === 'running', `${piBefore?.kind}:${piBefore?.status}`)
if (piBefore && piBefore.status === 'running') await svc.pipeline.completeManualStep(run.id, 'project-intro', 'passed', 'verify: 按 SKILL steward-project-intro 完成项目介绍')
let r = svc.pipeline.getRun(run.id)
let byName = Object.fromEntries(r.steps.map(s => [s.name, s]))
for (const n of expectSkip) check(`远程跳过 ${n}`, byName[n]?.status === 'skipped', byName[n]?.status)
for (const n of expectDryPublish) check(`dry-run 执行 ${n}`, byName[n]?.status === 'passed' && byName[n]?.evidence?.dryRun === true, `${byName[n]?.status}: ${(byName[n]?.evidence?.summary || '').slice(0, 60)}`)
for (const n of ['version-consistency', 'changelog-nonempty', 'readme-exists', 'ai-card', 'secrets-check']) {
  check(`执行 ${n}`, ['passed', 'failed'].includes(byName[n]?.status), `${byName[n]?.status}: ${(byName[n]?.evidence?.summary || '').slice(0, 80)}`)
}
const readmeSnap = readFileSync(join(root, 'README.md'), 'utf8')
if (!readmeSnap.includes(ver)) {
  check('readme-exists 阻断 run', r.status === 'blocked', r.status)
  for (const s of r.steps.filter(x => x.status === 'failed')) {
    await svc.pipeline.waiveStep(run.id, s.name, `远程仓库文档未含版本 ${ver} 说明，豁免`, 'verify')
  }
}
r = svc.pipeline.getRun(run.id)
check('run 终态 done', r.status === 'done', r.status)
const rel = svc.store.list('releases').find(x => x.projectId === p2.id)
check('release 生成', !!rel, rel?.version)
check('changelog 从快照提取', !!rel?.changelog && !rel.changelog.startsWith('release '), (rel?.changelog || '').slice(0, 60))
check('阶段 → operating', svc.getProject(p2.id).stage === 'operating', svc.getProject(p2.id).stage)
check('dry-run 不产生上架记录', svc.store.list('listings').filter(l => l.projectId === p2.id).length === 0)

// 7. 一键上架（真实模式 + 注入 IO，不触碰外网/真实发布）：发布成功后 listing 自动 listed
const work = join(tmpdir(), `steward-proj-${Date.now()}`)
mkdirSync(work, { recursive: true })
writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'verify-oneclick', version: '1.0.0', description: 'verify one click listing', dsh: { bundle: { patch: './cordis.patch.yml' } } }, null, 2))
writeFileSync(join(work, 'README.md'), '# verify-oneclick\n\nInstall: dsh plugin add verify-oneclick\n\n## 1.0.0\n\nFirst release. ' + 'x'.repeat(60) + '\n')
writeFileSync(join(work, 'CHANGELOG.md'), '# Changelog\n\n## [1.0.0]\n\n- init\n')
writeFileSync(join(work, 'cordis.patch.yml'), '[]\n')

const dataDir2 = join(tmpdir(), `steward-verify-listing-${Date.now()}`)
const calls = []
const fetchMock = async (url) => {
  if (String(url).includes('registry.npmjs.org/verify-oneclick/1.0.0')) return { ok: false, status: 404, text: async () => '' }
  if (String(url).includes('registry.npmmirror.com/verify-oneclick/1.0.0')) return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }
  return { ok: false, status: 404, text: async () => '' }
}
const svc2 = new StewardService({
  dataDir: dataDir2, dryRun: false,
  publishIo: {
    runCmd: (cmd, args, cwd) => { calls.push(`${cmd} ${args.join(' ')} @ ${cwd}`); return { code: 0, out: 'ok' } },
    fetch: fetchMock,
  },
})
const chNpm = await svc2.listing.registerChannel({ name: 'npm', category: 'npm-registry', materialTemplate: [{ key: 'readme', label: 'README', kind: 'file', required: true }, { key: 'description', label: 'description', kind: 'text', required: true }] }, 'verify')
const chMirror = await svc2.listing.registerChannel({ name: 'npmmirror', category: 'mirror', materialTemplate: [] }, 'verify')
const chGh = await svc2.listing.registerChannel({ name: 'GitHub', category: 'source-repo', materialTemplate: [] }, 'verify')
const chMarket = await svc2.listing.registerChannel({ name: 'DSH市场', category: 'plugin-market', materialTemplate: [] }, 'verify')
const tpl = await svc2.store.create('templates', {
  id: 'tpl-verify-oneclick', appliesTo: 'dsh-plugin',
  steps: [
    { name: 'version-consistency', kind: 'auto-check', checker: 'version-consistency', blocking: true, waivable: true },
    { name: 'npm-publish', kind: 'auto-publish', publishAction: 'npm-publish', blocking: true, waivable: true },
    { name: 'mirror-verify', kind: 'auto-publish', publishAction: 'mirror-verify', blocking: true, waivable: true },
  ],
}, 'verify')
check('模板创建', !!tpl?.id)
const pOne = await svc2.registerProject({ name: 'verify-oneclick', rootPath: work, type: 'dsh-plugin' }, 'verify')
const runAuto = await svc2.pipeline.startRun({ projectId: pOne.id, version: '1.0.0', templateId: 'tpl-verify-oneclick' }, 'verify')
for (const st of runAuto.steps) {
  try { await svc2.pipeline.executeStep(runAuto.id, st.name, { confirm: true }) } catch (e) { console.log(`  step ${st.name} threw: ${e.code} ${e.message}`) }
}
const rAuto = svc2.pipeline.getRun(runAuto.id)
check('一键上架 run 完成', rAuto.status === 'done', rAuto.status + ' / ' + rAuto.steps.map(s => `${s.name}:${s.status}`).join(','))
check('真实 npm publish 被调用', calls.some(c => c.startsWith('npm publish')), calls.join(' | ').slice(0, 120))
const listings = svc2.store.list('listings').filter(l => l.projectId === pOne.id)
check('自动创建 npm + 镜像上架记录', listings.length === 2, listings.map(l => `${l.channelId}:${l.status}`).join(','))
check('npm 上架记录 listed', listings.find(l => l.channelId === chNpm.id)?.status === 'listed')
check('npm platformUrl 正确', listings.find(l => l.channelId === chNpm.id)?.platformUrl === 'https://www.npmjs.com/package/verify-oneclick')
const npmListing = listings.find(l => l.channelId === chNpm.id)
check('必需材料自动补齐（readme+description）', npmListing?.materials.every(m => m.ok), JSON.stringify(npmListing?.materials))
check('镜像上架记录 listed', listings.find(l => l.channelId === chMirror.id)?.status === 'listed', listings.find(l => l.channelId === chMirror.id)?.status)
check('未发布渠道不产生上架记录', !listings.some(l => l.channelId === chGh.id || l.channelId === chMarket.id))
check('上架事件已记录', svc2.store.list('events').some(e => e.projectId === pOne.id && e.kind === 'milestone' && String(e.text).includes('上架成功')))
check('发布 release 已生成', svc2.store.list('releases').some(x => x.projectId === pOne.id && x.version === '1.0.0'))
check('项目阶段 → operating（上架后进入运营）', svc2.getProject(pOne.id).stage === 'operating', svc2.getProject(pOne.id).stage)

// 8. 非 GitHub/npm URL → REMOTE_UNSUPPORTED
const p3 = await svc.registerProject({ name: 'verify-bad', rootPath: 'https://gitee.com/a/b', type: 'research' }, 'verify')
try { await svc.remote.ensureSnapshot(p3); check('不支持的 URL 报 REMOTE_UNSUPPORTED', false) }
catch (e) { check('不支持的 URL 报 REMOTE_UNSUPPORTED', e.code === 'REMOTE_UNSUPPORTED', e.code) }

// 9. 远程发布（真实模式 + 注入 IO）：remote 模式执行 npm-publish/mirror-verify 并自动上架
const dataDir3 = join(tmpdir(), `steward-verify-remote-pub-${Date.now()}`)
const calls3 = []
const realFetch = globalThis.fetch
const fetchMock3 = async (url, opts) => {
  const u = String(url)
  // npm 版本存在性检查（mock 为已存在）与镜像校验（mock 为已同步）；元数据与 tarball 下载走真实网络
  if (u.includes('registry.npmjs.org/is-number/7.0.0')) return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }
  if (u.includes('registry.npmmirror.com/is-number/7.0.0')) return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }
  return realFetch(url, opts)
}
const svc3 = new StewardService({ dataDir: dataDir3, dryRun: false, publishIo: { runCmd: (cmd, args, cwd) => { calls3.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: 'ok' } }, fetch: fetchMock3 } })
await svc3.listing.registerChannel({ name: 'npm', category: 'npm-registry', materialTemplate: [] }, 'verify')
await svc3.listing.registerChannel({ name: 'npmmirror', category: 'mirror', materialTemplate: [] }, 'verify')
await svc3.store.create('templates', { id: 'tpl-verify-rpub', appliesTo: 'dsh-plugin', steps: [{ name: 'npm-publish', kind: 'auto-publish', publishAction: 'npm-publish', blocking: true, waivable: true }, { name: 'mirror-verify', kind: 'auto-publish', publishAction: 'mirror-verify', blocking: true, waivable: true }] }, 'verify')
const pR = await svc3.registerProject({ name: 'verify-npm-real', rootPath: 'https://www.npmjs.com/package/is-number', type: 'dsh-plugin' }, 'verify')
const runR = await svc3.pipeline.startRun({ projectId: pR.id, templateId: 'tpl-verify-rpub' }, 'verify')
check('远程 run 默认版本取自快照', runR.version === '7.0.0', runR.version)
for (const st of runR.steps) {
  try { await svc3.pipeline.executeStep(runR.id, st.name, { confirm: true }) } catch (e) { console.log(`  step ${st.name} threw: ${e.code} ${e.message}`) }
}
const rR = svc3.pipeline.getRun(runR.id)
const byR = Object.fromEntries(rR.steps.map(s => [s.name, s]))
check('远程 npm 已存在同版本 → npm-publish 跳过并标记 published', byR['npm-publish']?.status === 'skipped' && byR['npm-publish']?.evidence?.published === true, `${byR['npm-publish']?.status}: ${byR['npm-publish']?.evidence?.summary}`)
check('远程 mirror-verify 真实执行通过', byR['mirror-verify']?.status === 'passed', `${byR['mirror-verify']?.status}: ${byR['mirror-verify']?.evidence?.summary}`)
const lR = svc3.store.list('listings').filter(l => l.projectId === pR.id)
check('远程发布自动上架 npm + 镜像', lR.length === 2 && lR.every(l => l.status === 'listed'), lR.map(l => `${l.channelId}:${l.status}`).join(','))
check('远程 run 完成', rR.status === 'done', rR.status)

// 10. 采集器：元数据推导与 npmmirror 下载接口
check('deriveMeta：npm URL 识别包名', deriveMeta({ remote: 'https://www.npmjs.com/package/dsh-application-blueprint-library' }).pkgName === 'dsh-application-blueprint-library')
check('deriveMeta：GitHub URL 识别仓库', deriveMeta({ remote: 'https://github.com/chendb888/dsh-project-board' }).repo === 'chendb888/dsh-project-board')
const mirrorRes = await collectors.mirror.fetch([{ id: 'lst-x', pkgName: '@chendb888/dsh-project-board' }], null, { fetch: async (url) => ({ json: async () => ({ downloads: String(url).includes('/downloads/point/last-month/') ? 331 : undefined }) }) })
check('npmmirror 采集走 downloads API', mirrorRes.metrics['lst-x'].downloads === 331)
const npmZero = await collectors['npm-registry'].fetch([{ id: 'lst-n', pkgName: 'x-zero-pkg' }], null, { npmRetryDelayMs: 1, fetch: async (url) => ({ json: async () => String(url).includes('downloads/range') ? ({ downloads: [{ day: '2026-12-19', downloads: 0 }] }) : ({ downloads: 0, end: '2026-12-19' }) }) })
check('npm 统计滚动期返回 0 时不覆盖为 0（跳过写入）', npmZero.metrics['lst-n'] && Object.keys(npmZero.metrics['lst-n']).length === 0, JSON.stringify(npmZero.metrics['lst-n']))
{
  const emptyDir = join(tmpdir(), `steward-empty-notes-${Date.now()}`)
  mkdirSync(emptyDir, { recursive: true })
  writeFileSync(join(emptyDir, 'package.json'), JSON.stringify({ name: 'x-no-notes', version: '9.9.9' }))
const evNoNotes = await executePublish('release-notes', { project: { name: 'x-no-notes', rootPath: emptyDir, type: 'dsh-plugin' }, run: { version: '9.9.9' }, dryRun: false, io: { runCmd: () => ({ code: 1, out: '' }), fetch: async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' }) } })
  check('版本说明缺失且无可汇总提交时发布前门禁失败', evNoNotes.exitCode === 1 && !existsSync(join(emptyDir, 'CHANGELOG.md')) && !existsSync(join(emptyDir, 'README.md')), evNoNotes.summary)
  rmSync(emptyDir, { recursive: true, force: true })
}
const marketRes = await collectors['plugin-market'].fetch([{ id: 'lst-m', pkgName: '@chendb888/dsh-project-steward' }], null, { fetch: async () => ({ json: async () => ({ plugins: [{ name: 'dsh-project-steward', npm: '@chendb888/dsh-project-steward', downloads: 1247, stars: 0 }] }) }) })
check('DSH市场采集：官方市场下载计入 downloads', marketRes.metrics['lst-m'].downloads === 1247 && marketRes.metrics['lst-m'].marketDownloads === 1247)
const fbRes = await collectors['plugin-market'].fetch([{ id: 'lst-f', pkgName: 'x-fallback-pkg' }], null, { fetch: async (url) => ({ json: async () => String(url).includes('awesome-dsh-plugin.com') ? ({ plugins: [{ name: 'x-fallback-pkg', npm: null, downloads: null }] }) : ({ downloads: 4321 }) }) })
check('DSH市场官方未出数时记 0（不复制 npm 下载）', fbRes.metrics['lst-f'].downloads === 0 && fbRes.metrics['lst-f'].marketDownloads === 0)
const failRes = await collectors['plugin-market'].fetch([{ id: 'lst-x', pkgName: '@chendb888/dsh-project-steward' }], null, { marketRetryDelayMs: 1, fetch: async () => { throw new Error('fetch failed') } })
check('DSH市场索引抓取失败时跳过写入（不用 0 覆盖已有数据）', !failRes.metrics['lst-x'])
{
  const aiDir = join(tmpdir(), `steward-auto-ai-${Date.now()}`)
  mkdirSync(aiDir, { recursive: true })
  writeFileSync(join(aiDir, 'package.json'), JSON.stringify({ name: 'x-auto-ai', version: '1.0.0' }))
  writeFileSync(join(aiDir, 'README.md'), '# x-auto-ai\n\n用于验证 AI 卡片自动生成的示例项目。\n\n## 功能特性\n\n- **示例功能**：自动生成 AI 卡片。\n\n## 使用\n\n安装后直接使用。\n')
  const evAi = await executePublish('ai-card', { project: { name: 'x-auto-ai', rootPath: aiDir, type: 'dsh-plugin' }, run: { version: '1.0.0' }, dryRun: false, io: { runCmd: () => ({ code: 0, out: '' }), fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) } })
  const rd = readFileSync(join(aiDir, 'README.md'), 'utf8')
  check('发布前自动生成 AI 卡片（写入 README，含功能/使用/版本）', evAi.exitCode === 0 && rd.includes('AI 卡片') && rd.includes('1.0.0') && rd.includes('功能清单') && rd.includes('如何使用'), evAi.summary)
  rmSync(aiDir, { recursive: true, force: true })
}
const mirrorYRes = await collectors['mirror'].fetch([{ id: 'lst-mir', pkgName: 'x-mirror-pkg' }], null, { fetch: async (url) => ({ json: async () => String(url).includes('last-month') ? ({ downloads: 631, start: '2026-11-23', end: '2026-12-22' }) : ({ downloads: 15, start: '2026-12-22', end: '2026-12-22' }) }) })
check('npmmirror 采集：下载 + 昨日（last-day）', mirrorYRes.metrics['lst-mir'].downloads === 631 && mirrorYRes.metrics['lst-mir'].downloadsYesterday === 15)
{
  const ydDir = join(tmpdir(), `steward-verify-yday-${Date.now()}`)
  mkdirSync(ydDir, { recursive: true })
  const svcY = new StewardService({ dataDir: ydDir, dryRun: true })
  const py = await svcY.registerProject({ name: 'verify-yday', rootPath: ydDir, type: 'dsh-plugin' }, 'verify')
  const cN = await svcY.listing.registerChannel({ name: 'npm', category: 'npm-registry' }, 'verify')
  const cM = await svcY.listing.registerChannel({ name: 'npmmirror', category: 'mirror' }, 'verify')
  const cK = await svcY.listing.registerChannel({ name: 'DSH市场', category: 'plugin-market' }, 'verify')
  await svcY.ops.addMetric({ projectId: py.id, channelId: cN.id, date: '2026-12-23', metrics: { downloads: 5540, downloadsYesterday: 116 }, overwrite: true }, 'verify')
  await svcY.ops.addMetric({ projectId: py.id, channelId: cM.id, date: '2026-12-23', metrics: { downloads: 631, downloadsYesterday: 15 }, overwrite: true }, 'verify')
  await svcY.ops.addMetric({ projectId: py.id, channelId: cK.id, date: '2026-12-23', metrics: { downloads: 6171 }, overwrite: true }, 'verify')
  const smY = svcY.storeSummary()
  const mkY = smY.perProject[0].channels.find(c => c.channelId === cK.id)
  check('DSH市场昨日 = npm 昨日 + npmmirror 昨日（参考），不计入昨日合计', mkY.downloadsYesterday === 131 && smY.perProject[0].downloadsYesterday === 131 && smY.totals.downloadsYesterday === 131, JSON.stringify({ mkt: mkY.downloadsYesterday, py: smY.perProject[0].downloadsYesterday, total: smY.totals.downloadsYesterday }))
  check('DSH市场 = npm + npmmirror 的参考快照，不计入下载合计（不重复计算）', smY.perProject[0].downloads === 5540 + 631 && smY.totals.downloads === 6171 && mkY.countedInTotal === false && smY.perProject[0].channels.filter(c => c.countedInTotal).length === 2 && smY.perProject[0].channels.find(c => c.countedInTotal).downloads === 5540, JSON.stringify({ downloads: smY.perProject[0].downloads, total: smY.totals.downloads, counted: smY.perProject[0].channels.filter(c => c.countedInTotal).map(c => c.channelId) }))
}
const npmTransient = await collectors['npm-registry'].fetch([{ id: 'lst-nt', pkgName: 'x-npm-transient' }], null, { npmRetryDelayMs: 1, fetch: async (url) => {
  const u = String(url)
  if (u.includes('/range/')) return { json: async () => ({ downloads: [{ day: '2026-12-20', downloads: 200 }, { day: '2026-12-21', downloads: 116 }, { day: '2026-12-22', downloads: 0 }] }) }
  return { json: async () => ({ downloads: 0, end: '2026-12-21' }) }
} })
check('npm 昨日瞬时 0 时用范围接口同日值校正（不清零）', npmTransient.metrics['lst-nt'].downloadsYesterday === 116 && npmTransient.metrics['lst-nt'].downloadsLastDayMs === Date.parse('2026-12-21T00:00:00Z'))

// 11. 一键部署全市场（deployAll）：本地项目 + 注入 IO，不上外网/不真发布
const workD = join(tmpdir(), `steward-deploy-${Date.now()}`)
mkdirSync(workD, { recursive: true })
writeFileSync(join(workD, 'package.json'), JSON.stringify({ name: 'x-deploy-test', version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }, null, 2))
writeFileSync(join(workD, 'CHANGELOG.md'), '# Changelog\n\n## [1.0.0]\n\n### Added\n\n- init\n')
writeFileSync(join(workD, 'README.md'), '# x-deploy-test\n\n## 功能特性\n\n- **测试功能**：用于验证部署流程。\n\n## 使用\n\n安装后直接使用。\n\n## AI 卡片（AI Usage Card） · x-deploy-test\n\n适用版本：v1.0.0\n\n### 功能清单（全部功能）\n\n- 功能：测试部署流程，验证一键部署工作流全渠道上架。\n\n### 如何使用\n\n- 使用：安装后按 README 操作，用户说「测试」时 AI 执行部署流程并逐步引导。\n- 不会用怎么办：先读本卡片，按功能清单与使用步骤说明。\n')
const dataDir4 = join(tmpdir(), `steward-verify-deploy-${Date.now()}`)
const callsD = []
const fetchD = async (url) => {
  const u = String(url)
  if (u.includes('registry.npmjs.org/x-deploy-test/1.0.0')) return { ok: false, status: 404, json: async () => ({}), text: async () => '' }
  if (u.includes('registry.npmjs.org/x-deploy-test')) return { ok: true, status: 200, json: async () => ({ 'dist-tags': { latest: '1.0.0' }, readme: '# x-deploy-test\n\n## AI 卡片（AI Usage Card）\n\n- 功能：验证\n- 使用：npm install\n' }) }
  if (u.includes('registry.npmmirror.com/x-deploy-test')) return { ok: true, status: 200, json: async () => ({ downloads: 1, readme: '# x-deploy-test\n\n## AI 卡片（AI Usage Card）\n\n- 功能：验证\n- 使用：npm install\n' }) }
  if (u.includes('awesome-dsh-plugin.com')) return { ok: true, status: 200, json: async () => ({ plugins: [{ name: 'x-deploy-test', npm: 'x-deploy-test', downloads: 500, stars: 0 }] }) }
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' }
}
const svcD = new StewardService({ dataDir: dataDir4, dryRun: false, publishIo: { runCmd: (cmd, args) => { callsD.push(cmd); return { code: 0, out: 'ok' } }, fetch: fetchD } })
svcD.collector.collectNow = async () => []
await svcD.listing.registerChannel({ name: 'npm', category: 'npm-registry' }, 'verify')
await svcD.listing.registerChannel({ name: 'GitHub', category: 'source-repo' }, 'verify')
await svcD.listing.registerChannel({ name: 'DSH市场', category: 'plugin-market' }, 'verify')
await svcD.listing.registerChannel({ name: 'npmmirror', category: 'mirror' }, 'verify')
const pD = await svcD.registerProject({ name: 'x-deploy-test', rootPath: workD, type: 'dsh-plugin' }, 'verify')
const dep = await svcD.deployAll({})
const rD = dep.results[0]
check('deployAll 返回版本', rD?.version === '1.0.0', JSON.stringify(rD?.version))
check('deployAll 4 个渠道均处理', (rD?.channels || []).length === 4, (rD?.channels || []).map(c => c.channel + ':' + c.status).join(','))
check('deployAll 停在 project-intro 手动步骤（AI 按 SKILL steward-project-intro 执行）', rD?.runStatus === 'running' && (rD?.steps || []).some(s => s.name === 'project-intro' && s.status === 'running'), JSON.stringify((rD?.steps || []).map(s => s.name + ':' + s.status)))
await svcD.pipeline.completeManualStep(rD.runId, 'project-intro', 'passed', 'verify: 按 SKILL steward-project-intro 写完项目介绍')
const rDdone = svcD.store.readRun(rD.runId)
check('回填 project-intro 后 run 完成', rDdone.status === 'done', rDdone.status)
const listingsD = svcD.store.list('listings').filter(l => l.projectId === pD.id)
check('回填后 4 个渠道全部上架（listed）', listingsD.length === 4 && listingsD.every(l => l.status === 'listed'), listingsD.map(l => l.id + ':' + l.status).join(','))
check('deployAll 生成 release 与 4 条 listing', svcD.store.list('releases').some(x => x.projectId === pD.id && x.version === '1.0.0') && listingsD.length === 4)
check('deployAll 触发 npm 发布（mock）', callsD.includes('npm'))
const relD = svcD.store.list('releases').find(x => x.projectId === pD.id && x.version === '1.0.0')
check('deployAll 版本说明（changelog）完整提取并入库（含 ### 小节）', !!relD?.changelog && relD.changelog.includes('## [1.0.0]') && relD.changelog.includes('### Added') && relD.changelog.includes('- init'), String(relD?.changelog || '').slice(0, 60))
check('deployAll 是工作流 run（runId + 步骤记录 + 模板）', !!rD?.runId && rDdone.status === 'done' && (rD.steps || []).length >= 5 && svcD.store.list('templates').some(t => t.id === 'tpl-deploy-all'), JSON.stringify((rD?.steps || []).map(s => s.name + ':' + s.status)))
const workD2 = join(tmpdir(), `steward-deploy2-${Date.now()}`)
mkdirSync(workD2, { recursive: true })
writeFileSync(join(workD2, 'package.json'), JSON.stringify({ name: 'x-deploy-other', version: '2.0.0' }, null, 2))
const pD2 = await svcD.registerProject({ name: 'x-deploy-other', rootPath: workD2, type: 'dsh-plugin' }, 'verify')
const depSel = await svcD.deployAll({ projectIds: [pD.id], dryRun: true })
check('deployAll 支持选中项目（projectIds）', depSel.results.length === 1 && depSel.results[0].projectId === pD.id && !depSel.results.some(r => r.projectId === pD2.id), JSON.stringify(depSel.results.map(r => r.projectId)))
rmSync(workD2, { recursive: true, force: true })

// 12. 竞品发现排除自己及自己账号下的项目
{
  const selfP = { id: 'p-self', name: '项目管家', type: 'dsh-plugin', remote: 'https://github.com/chendb888/dsh-project-steward', notes: 'npm 包名 @chendb888/dsh-project-steward' }
  const comps = await discoverCompetitors(selfP, { fetch: async (url) => {
    const u = String(url)
    if (u.includes('registry.npmjs.org/-/v1/search')) return { json: async () => ({ objects: [
      { package: { name: '@chendb888/dsh-project-steward', description: 'self', links: { npm: 'https://npmjs.com/package/@chendb888/dsh-project-steward' }, keywords: [], date: '2026-01-01', publisher: { username: 'chendb888' } } },
      { package: { name: '@other/competitor', description: 'c', links: { npm: 'https://npmjs.com/package/@other/competitor' }, keywords: [], date: '2026-01-01', publisher: { username: 'other' } } },
    ] }) }
    if (u.includes('api.github.com/search/repositories')) return { json: async () => ({ items: [
      { full_name: 'chendb888/dsh-project-steward', html_url: 'https://github.com/chendb888/dsh-project-steward', stargazers_count: 1, forks_count: 0, owner: { login: 'chendb888' }, description: 'self', topics: [] },
      { full_name: 'other/competitor', html_url: 'https://github.com/other/competitor', stargazers_count: 2, forks_count: 1, owner: { login: 'other' }, description: 'c', topics: [] },
    ] }) }
    return { json: async () => ({}) }
  } })
  check('竞品发现排除自己和自己的项目', comps.length === 2 && comps.every(c => /competitor/.test(c.name)) && !comps.some(c => /chendb888|dsh-project-steward|项目管家/.test(c.name)), comps.map(c => c.name).join(','))
}

// 12. 近 7 天数据与增长曲线：range API + 台账回退
{
  const iso = d => d.toISOString().slice(0, 10)
  const addD = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
  const end = addD(iso(new Date()), -1)
  const start = addD(end, -6)
  const dayList = [0, 1, 2, 3, 4, 5, 6].map(i => addD(start, i))
  const dayList14 = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map(d => addD(start, d))
  const workT = join(tmpdir(), `steward-trend-${Date.now()}`)
  mkdirSync(workT, { recursive: true })
  writeFileSync(join(workT, 'package.json'), JSON.stringify({ name: 'x-trend-pkg', version: '1.0.0' }))
  const tDir = join(tmpdir(), `steward-trend-data-${Date.now()}`)
  const svcT = new StewardService({ dataDir: tDir, dryRun: true, publishIo: { ghToken: '', fetch: async (url) => {
    const u = String(url)
    if (u.includes('api.npmjs.org/downloads/range')) return { ok: true, status: 200, json: async () => ({ downloads: dayList14.map((day, i) => ({ day, downloads: (i + 1) * 10 })) }) }
    if (u.includes('registry.npmmirror.com/downloads/range')) return { ok: true, status: 200, json: async () => ({ downloads: dayList14.map((day, i) => ({ day, downloads: i + 1 })) }) }
    return { ok: false, status: 404, json: async () => ({}) }
  } }, io: { fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) } })
  const pT = await svcT.registerProject({ name: 'x-trend-test', rootPath: workT, type: 'dsh-plugin', notes: '包名 @x-trend-pkg' }, 'verify')
  const tr = await svcT.statsTrend({ days: 7 })
  const last = tr.series[tr.series.length - 1]
  check('近 7 天：窗口 7 天且截至昨日', tr.days === 7 && tr.dates.length === 7 && tr.end === end && tr.start === start, JSON.stringify({ start: tr.start, end: tr.end }))
  check('近 7 天：npm / npmmirror 每日下载来自 range API', last.npm === 140 && last.npmmirror === 14 && last.downloads === 154, JSON.stringify(last))
  check('近 7 天：DSH市场 = npm + npmmirror 同口径', last.market === 154 && tr.perProject[0].sources.npm === 'api' && tr.perProject[0].sources.npmmirror === 'api', JSON.stringify(tr.perProject[0].sources))
  check('近 7 天：下载合计=npm+npmmirror（DSH市场市场快照不重复计入）', tr.summary.downloads7 === 847 && tr.summary.avg === 121 && tr.summary.peak && tr.summary.peak.value === 154 && tr.summary.growthPct === 175 && last.downloads === last.npm + last.npmmirror, JSON.stringify(tr.summary))
  // 台账回退
  const svcF = new StewardService({ dataDir: join(tmpdir(), `steward-trend-fb-${Date.now()}`), dryRun: true, publishIo: { ghToken: '', fetch: async () => { throw new Error('offline') } }, io: { fetch: async () => { throw new Error('offline') } } })
  const workF = join(tmpdir(), `steward-trend-fb-work-${Date.now()}`)
  mkdirSync(workF, { recursive: true })
  writeFileSync(join(workF, 'package.json'), JSON.stringify({ name: 'x-trend-fb', version: '1.0.0' }))
  const pF = await svcF.registerProject({ name: 'x-trend-fb', rootPath: workF, type: 'dsh-plugin', notes: '包名 @x-trend-fb' }, 'verify')
  const cN = await svcF.listing.registerChannel({ name: 'npm', category: 'npm-registry' }, 'verify')
  const cM = await svcF.listing.registerChannel({ name: 'npmmirror', category: 'mirror' }, 'verify')
  const cG = await svcF.listing.registerChannel({ name: 'GitHub', category: 'source-repo' }, 'verify')
  const collectDate = addD(end, 1)
  await svcF.ops.addMetric({ projectId: pF.id, channelId: cN.id, date: collectDate, metrics: { downloads: 500, downloadsYesterday: 40, downloadsLastDayMs: Date.parse(end + 'T00:00:00Z') }, overwrite: true }, 'verify')
  await svcF.ops.addMetric({ projectId: pF.id, channelId: cM.id, date: collectDate, metrics: { downloads: 100, downloadsYesterday: 5, downloadsLastDayMs: Date.parse(end + 'T00:00:00Z') }, overwrite: true }, 'verify')
  await svcF.ops.addMetric({ projectId: pF.id, channelId: cG.id, date: collectDate, metrics: { downloads: 0, views: 9, viewsYesterday: 3, clones: 20, clonesYesterday: 2, comments: 4 }, overwrite: true }, 'verify')
  const trF = await svcF.statsTrend({ days: 7 })
  const lastF = trF.series[trF.series.length - 1]
  check('近 7 天：API 失败时回退台账昨日值', lastF.npm === 40 && lastF.npmmirror === 5 && lastF.downloads === 45 && lastF.views === 3 && lastF.clones === 2 && trF.perProject[0].sources.npm === 'ledger', JSON.stringify(lastF))
}

rmSync(dataDir, { recursive: true, force: true })
rmSync(dataDir2, { recursive: true, force: true })
rmSync(dataDir3, { recursive: true, force: true })
rmSync(dataDir4, { recursive: true, force: true })
rmSync(work, { recursive: true, force: true })
rmSync(workD, { recursive: true, force: true })
console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAIL`)
process.exit(fails === 0 ? 0 : 1)
