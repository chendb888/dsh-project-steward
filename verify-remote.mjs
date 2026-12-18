// 远程-only 模式独立验证（不触碰真实台账）：临时 dataDir + dryRun。
import { StewardService } from './src/service.js'
import { isRemote, parseGitHubRepo } from './src/remote.js'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dataDir = join(tmpdir(), `steward-verify-${Date.now()}`)
const svc = new StewardService({ dataDir, dryRun: true })
let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1. parseGitHubRepo
check('parse .git 后缀', JSON.stringify(parseGitHubRepo('https://github.com/a/b.git')) === '{"owner":"a","repo":"b"}')
check('parse 普通 URL', parseGitHubRepo('https://github.com/a/b')?.repo === 'b')
check('非 GitHub → null', parseGitHubRepo('https://gitee.com/a/b') === null)

// 2. 注册：仅 remote URL（rootPath 省略）——用另一个仓库避免 dupCheck
const p1 = await svc.registerProject({ name: 'verify-remote-a', remote: 'https://github.com/octocat/Hello-World', type: 'dsh-plugin' }, 'verify')
check('remote-only 注册成功', !!p1?.id)
check('sourceMode=remote', p1.sourceMode === 'remote', `got ${p1.sourceMode}`)
check('isRemote 判定', isRemote(p1))
// rootPath 也省略且无 remote → 报错
try { await svc.registerProject({ name: 'x', type: 'dsh-plugin' }, 'verify'); check('无 rootPath/remote 应报错', false) }
catch (e) { check('无 rootPath/remote 报错', e.code === 'INVALID_INPUT', e.code) }

// 3. 注册：rootPath=URL（旧数据兼容）
const p2 = await svc.registerProject({ name: 'verify-remote-b', rootPath: 'https://github.com/chendb888/dsh-project-steward', type: 'dsh-plugin' }, 'verify')
check('URL rootPath → sourceMode=remote', p2.sourceMode === 'remote')

// 4. 快照拉取
const root = await svc.remote.ensureSnapshot(p2)
check('快照根目录存在', root.includes('src-root'))
const { readFileSync, existsSync } = await import('node:fs')
check('快照含 package.json', existsSync(join(root, 'package.json')))
check('快照含 README', existsSync(join(root, 'README.md')))
// 缓存复用（第二次应直接命中）
const root2 = await svc.remote.ensureSnapshot(p2)
check('缓存复用同一路径', root2 === root)

// 5. 端到端 run：逐步执行，验证跳过/执行/完成
const pkgSnap = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const ver = pkgSnap.version
check('快照版本可读', /^\d+\.\d+\.\d+$/.test(ver), ver)
const run = await svc.pipeline.startRun({ projectId: p2.id, version: ver }, 'verify')
check('run 启动', run.status === 'running' && run.steps.length === 11)
const expectSkip = new Set(['git-clean', 'build', 'test', 'npm-publish', 'mirror-verify', 'github-push', 'market-pr'])
for (const st of run.steps) {
  try { await svc.pipeline.executeStep(run.id, st.name, { confirm: true }) } catch (e) { console.log(`  step ${st.name} threw: ${e.code} ${e.message}`) }
}
const r = svc.pipeline.getRun(run.id)
const byName = Object.fromEntries(r.steps.map(s => [s.name, s]))
for (const n of expectSkip) check(`跳过 ${n}`, byName[n]?.status === 'skipped', byName[n]?.status)
for (const n of ['version-consistency', 'changelog-nonempty', 'readme-exists', 'secrets-check']) {
  check(`执行 ${n}`, ['passed', 'failed'].includes(byName[n]?.status), `${byName[n]?.status}: ${(byName[n]?.evidence?.summary || '').slice(0, 80)}`)
}
// 常青：远程文档已含当前版本 → run 直接完成；否则 readme-exists 正确阻断 → 走豁免链路完成
const readmeSnap = readFileSync(join(root, 'README.md'), 'utf8')
if (!readmeSnap.includes(ver)) {
  check('readme-exists 阻断 run', r.status === 'blocked', r.status)
  for (const s of r.steps.filter(x => x.status === 'failed')) {
    await svc.pipeline.waiveStep(run.id, s.name, `远程仓库文档未含版本 ${ver} 说明，豁免`, 'verify')
  }
} else {
  check('远程文档已含当前版本，run 未被阻断', r.status !== 'blocked', r.status)
}
const r2 = svc.pipeline.getRun(run.id)
check('run 终态 done', r2.status === 'done', r2.status)
const rel = svc.store.list('releases').find(x => x.projectId === p2.id)
check('release 生成', !!rel, rel?.version)
check('changelog 从快照提取', !!rel?.changelog && !rel.changelog.startsWith('release '), (rel?.changelog || '').slice(0, 60))
check('阶段 → operating', svc.getProject(p2.id).stage === 'operating', svc.getProject(p2.id).stage)

// 6. 非 GitHub URL → REMOTE_UNSUPPORTED
const p3 = await svc.registerProject({ name: 'verify-bad', rootPath: 'https://gitee.com/a/b', type: 'research' }, 'verify')
try { await svc.remote.ensureSnapshot(p3); check('非 GitHub 报 REMOTE_UNSUPPORTED', false) }
catch (e) { check('非 GitHub 报 REMOTE_UNSUPPORTED', e.code === 'REMOTE_UNSUPPORTED', e.code) }

rmSync(dataDir, { recursive: true, force: true })
console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAIL`)
process.exit(fails === 0 ? 0 : 1)
