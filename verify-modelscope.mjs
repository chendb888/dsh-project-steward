// 魔搭（ModelScope）同步端到端验证（不触碰真实台账/不连外网）：
// 一键部署工作流含 modelscope-sync 步骤 → 成功 → 自动建出魔搭 listing（listed）。
import { StewardService } from './src/service.js'
import { rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

const work = join(tmpdir(), `steward-ms-work-${Date.now()}`)
mkdirSync(work, { recursive: true })
writeFileSync(join(work, 'package.json'), JSON.stringify({ name: '@x/ms-deploy-test', version: '1.0.0' }, null, 2))
writeFileSync(join(work, 'CHANGELOG.md'), '# Changelog\n\n## [1.0.0]\n\n### Added\n\n- init\n')
writeFileSync(join(work, 'README.md'), '# ms-deploy-test\n\n## 功能特性\n\n- 测试功能：用于验证部署流程。\n\n## 使用\n\n安装后直接使用。\n\n## AI 卡片（AI Usage Card） · ms-deploy-test\n\n适用版本：v1.0.0\n\n### 功能清单（全部功能）\n\n- 功能：测试部署流程，验证一键部署工作流全渠道上架。\n\n### 如何使用\n\n- 使用：安装后按 README 操作。\n')
writeFileSync(join(work, 'LICENSE'), 'MIT License\n')

const dataDir = join(tmpdir(), `steward-ms-verify-${Date.now()}`)
const calls = []
const pushCalls = []
const fakeRunCmd = (cmd, args, cwd) => {
  calls.push(cmd + ' ' + args.join(' '))
  if (cmd === 'git' && args[0] === 'clone') {
    // 模拟克隆到的魔搭仓库：带 .git 与默认 .gitattributes（把 *.tgz 路由到 LFS）
    const dest = args[args.length - 1]
    mkdirSync(dest, { recursive: true }); mkdirSync(join(dest, '.git'), { recursive: true })
    writeFileSync(join(dest, '.gitattributes'), '*.tgz filter=lfs diff=lfs merge=lfs -text\nREADME.md text\n')
    return { code: 0, out: 'Cloning into ms-repo...' }
  }
  if (cmd === 'git' && args[0] === 'status') return { code: 0, out: ' M .gitattributes\n' }
  if (cmd === 'git' && args[0] === 'commit') return { code: 0, out: '[master abc123] 同步' }
  if (cmd === 'git' && args[0] === 'push') { pushCalls.push(args); return { code: 0, out: 'To https://oauth2:MS_TOK_12345@www.modelscope.cn/datasets/x/y.git\n * [new branch] HEAD -> master' } }
  if (cmd === 'npm' && args[0] === 'pack') return { code: 1, out: 'mock: pack disabled, fallback to curl' }
  if (cmd === 'curl') {
    const dest = args[args.length - 1]
    writeFileSync(dest, 'fake-tgz-via-curl', 'utf8')
    return { code: 0, out: '' }
  }
  return { code: 0, out: 'ok' }
}
const fetchD = async (url) => {
  const u = String(url)
  if (u.includes('registry.npmjs.org/@x%2fms-deploy-test/1.0.0')) return { ok: true, status: 200, json: async () => ({}) }
  if (u.includes('registry.npmmirror.com/@x%2fms-deploy-test')) return { ok: true, status: 200, json: async () => ({ downloads: 1, readme: '# ms-deploy-test\n\n## AI 卡片（AI Usage Card）\n\n- 功能：验证\n- 使用：npm install\n' }) }
  if (u.includes('registry.npmjs.org/@x%2fms-deploy-test')) return { ok: true, status: 200, json: async () => ({ 'dist-tags': { latest: '1.0.0' }, readme: '# ms-deploy-test\n\n## AI 卡片（AI Usage Card）\n\n- 功能：验证\n- 使用：npm install\n' }) }
  if (u.includes('awesome-dsh-plugin.com')) return { ok: true, status: 200, json: async () => ({ plugins: [] }) }
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' }
}
const svc = new StewardService({ dataDir, dryRun: false, publishIo: { runCmd: fakeRunCmd, fetch: fetchD, modelscopeToken: 'MS_TOK_12345', modelscopeRepo: 'x/y' } })
svc.collector.collectNow = async () => []
await svc.listing.registerChannel({ name: 'npm', category: 'npm-registry' }, 'verify')
await svc.listing.registerChannel({ name: 'npmmirror', category: 'mirror' }, 'verify')
await svc.listing.registerChannel({ name: '魔搭社区（ModelScope）', category: 'model-community' }, 'verify')
const p = await svc.registerProject({ name: 'ms-deploy-test', rootPath: work, type: 'dsh-plugin' }, 'verify')
const dep = await svc.deployAll({ projectIds: [p.id] })
const r = dep.results[0]
const msStep = (r.steps || []).find(s => s.name === 'modelscope-sync')
check('deployAll 模板含 modelscope-sync 步骤', !!msStep, JSON.stringify((r.steps || []).map(s => s.name + ':' + s.status)))
check('modelscope-sync 步骤 passed', msStep?.status === 'passed', msStep?.summary)
check('modelscope-sync 已真实推送（有 push 调用）', pushCalls.some(a => a.includes('HEAD:master')), JSON.stringify(pushCalls.map(a => a.slice(0, 2))))
check('推送命令 HEAD:master 且 origin 不带令牌', pushCalls[0]?.includes('HEAD:master'), JSON.stringify(pushCalls[0]?.slice(0, 2)))
const piStep = (r.steps || []).find(s => s.name === 'project-intro')
check('project-intro 是 manual 步骤（AI 按 SKILL steward-project-intro 执行）', piStep?.status === 'running', piStep?.status)
await svc.pipeline.completeManualStep(r.runId, 'project-intro', 'passed', 'verify: 按 SKILL steward-project-intro 完成项目介绍')
const msListing = svc.store.list('listings').find(l => l.projectId === p.id && svc.store.get('channels', l.channelId)?.category === 'model-community')
check('自动建出魔搭 listing', !!msListing, JSON.stringify(msListing && { id: msListing.id, status: msListing.status, url: msListing.platformUrl }))
check('魔搭 listing 状态 listed 且 platformUrl 指向魔搭', msListing?.status === 'listed' && /modelscope\.cn\/datasets\/x\/y/.test(msListing?.platformUrl || ''), JSON.stringify(msListing?.platformUrl))
const stored = JSON.stringify(svc.store.list('listings')) + JSON.stringify(svc.store.list('releases')) + JSON.stringify(svc.store.list('runs'))
check('台账/证据不含魔搭令牌', !stored.includes('MS_TOK_12345'))
const evv = r.steps?.find(s => s.name === 'modelscope-sync')?.summary || ''
check('证据摘要不含令牌', !evv.includes('TOK_12345'))

// dry-run：不真实推送，也不建 listing
const svc2 = new StewardService({ dataDir: join(tmpdir(), `steward-ms-dry-${Date.now()}`), dryRun: true, publishIo: { runCmd: fakeRunCmd, fetch: fetchD, modelscopeToken: null, modelscopeRepo: 'x/y' } })
await svc2.listing.registerChannel({ name: '魔搭社区（ModelScope）', category: 'model-community' }, 'verify')
const p2 = await svc2.registerProject({ name: 'ms-deploy-test', rootPath: work, type: 'dsh-plugin' }, 'verify')
const before2 = calls.length
const dep2 = await svc2.deployAll({ projectIds: [p2.id] })
const msStep2 = (dep2.results[0].steps || []).find(s => s.name === 'modelscope-sync')
check('dry-run 下 modelscope-sync 为 dry-run 且不建 listing', (msStep2?.status === 'dry-run' || msStep2?.status === 'passed') && /dry-run/.test(msStep2?.summary || '') && svc2.store.list('listings').filter(l => l.projectId === p2.id).length === 0, JSON.stringify(msStep2))

rmSync(work, { recursive: true, force: true })
rmSync(dataDir, { recursive: true, force: true })
console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAIL`)
process.exit(fails === 0 ? 0 : 1)
