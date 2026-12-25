// 「项目介绍 · AI 介绍卡」专项验证：
// 0.2.26 起不再写死自动同步程序 → 改为 工作流 manual 步骤（guide 指向 SKILL）+ SKILL 文档（skills/steward-project-intro/SKILL.md）。
import { StewardService } from './src/service.js'
import { templateFor } from './src/templates.js'
import { publishActions } from './src/publish/index.js'
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1) 内置模板：project-intro 是 manual 步骤（不是写死的 auto-publish action）
const tpl = templateFor('dsh-plugin', [])
const pi = tpl?.steps.find(s => s.name === 'project-intro')
check('模板含 project-intro 步骤', !!pi, JSON.stringify(tpl?.steps?.map(s => s.name)))
check('project-intro 是 manual 步骤（由 AI 按 SKILL 执行）', pi?.kind === 'manual', pi?.kind)
check('project-intro 是 blocking（必须通过）', pi?.blocking === true)
check('guide 指向 SKILL steward-project-intro', /steward-project-intro/.test(pi?.guide || ''), (pi?.guide || '').slice(0, 80))
check('guide 说明必须含 AI 介绍卡（AI Usage Card）', /AI 介绍卡|ai usage card/i.test(pi?.guide || ''))
check('不再有写死的 project-intro auto-publish action', !publishActions['project-intro'], JSON.stringify(Object.keys(publishActions)))

// 2) SKILL 文件存在且内容齐全
const skillPath = join(import.meta.dirname, 'skills', 'steward-project-intro', 'SKILL.md')
check('SKILL 文件存在（skills/steward-project-intro/SKILL.md）', existsSync(skillPath))
const skill = existsSync(skillPath) ? readFileSync(skillPath, 'utf8') : ''
check('SKILL frontmatter 有 name/description', /^---\n[\s\S]*?name:\s*"?steward-project-intro"?[\s\S]*?description:/m.test(skill))
for (const kw of ['AI 卡片', 'AI Usage Card', 'GitHub', 'About', 'ModelScope', '魔搭', 'npm', 'npmmirror', 'steward_release_manual']) {
  check(`SKILL 覆盖：${kw}`, skill.includes(kw))
}

// 3) 一键上架工作流里 project-intro 步骤的运行时行为（manual → pending → 回填 passed）
const dir = mkdtempSync(join(tmpdir(), 'steward-intro-'))
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@x/intro-test', version: '1.0.0' }, null, 2))
writeFileSync(join(dir, 'README.md'), '# Intro Test\n\n## AI 卡片（AI Usage Card）\n\n适用版本：v1.0.0\n')
const svc = new StewardService({ dataDir: join(tmpdir(), `steward-intro-data-${Date.now()}`), dryRun: true })
const p = await svc.registerProject({ name: 'Intro Test 项目', rootPath: dir, type: 'dsh-plugin' }, 'verify')
const tplId = await svc._ensureDeployWorkflowTemplate('dsh-plugin')
const savedTpl = svc.store.get('templates', tplId)
const savedPi = savedTpl?.steps.find(s => s.name === 'project-intro')
check('一键上架模板（tpl-deploy-all）含 manual project-intro', savedPi?.kind === 'manual' && savedPi?.blocking === true && /steward-project-intro/.test(savedPi?.guide || ''))
const run = await svc.pipeline.startRun({ projectId: p.id, version: '1.0.0', templateId: tplId, allowRegression: true, reason: 'verify' }, 'verify')
const step = await svc.pipeline.executeStep(run.id, 'project-intro', {})
check('执行 project-intro → manual 等待（running + guide 指引）', step.status === 'running' && /steward-project-intro/.test(step.evidence?.summary || ''), `${step.status}: ${(step.evidence?.summary || '').slice(0, 70)}`)
await svc.pipeline.completeManualStep(run.id, 'project-intro', 'passed', 'verify: 按 SKILL 完成')
const after = svc.store.readRun(run.id).steps.find(s => s.name === 'project-intro')
check('steward_release_manual 回填后 project-intro passed', after?.status === 'passed', after?.status)

rmSync(dir, { recursive: true, force: true })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
