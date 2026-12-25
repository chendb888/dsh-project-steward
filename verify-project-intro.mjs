// 「项目介绍（AI 介绍卡）」专项验证（mock fetch，不联网）：
// buildAiIntroCard 摘要 → project-intro 步骤同步 GitHub 仓库介绍 + 魔搭数据集简介 → 核验 npm/npmmirror README → 失败阻断。
import { executePublish, publishActions } from './src/publish/index.js'
import { buildAiIntroCard, extractAiCardSection } from './src/ai-card.js'
import { templateFor } from './src/templates.js'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1) 摘要生成器：≤350 字符，含 AI 卡片关键词 + 版本 + 功能
const cardBody = extractAiCardSection(`## AI 卡片（AI Usage Card） · Intro Test\n\n适用版本：v1.0.0\n\n### 功能清单（全部功能）\n\n- **功能A**：做某事\n- **功能B**：做另一些事\n\n### 如何使用\n\n- 安装后直接使用。\n- 用户说「怎么用」时按功能清单解释。\n`)?.body || ''
const intro = buildAiIntroCard({ name: 'Intro Test 项目', version: '1.0.0', cardBody })
check('AI 介绍卡摘要含「AI 卡片（AI Usage Card）」关键词', intro.includes('AI 卡片') && intro.includes('AI Usage Card'), intro)
check('AI 介绍卡摘要含当前版本与功能', intro.includes('1.0.0') && intro.includes('功能A'), intro)
check('AI 介绍卡摘要 ≤350 字符（GitHub description 上限）', [...intro].length <= 350, String([...intro].length))

// 2) project-intro 已加入一键上架模板（blocking）
const tpl = templateFor('dsh-plugin', [])
check('内置模板含 project-intro 步骤', !!tpl && tpl.steps.some(s => s.name === 'project-intro'))
const piDef = tpl?.steps.find(s => s.name === 'project-intro')
check('project-intro 为 blocking 步骤（必须通过）', piDef?.blocking !== false && piDef?.publishAction === 'project-intro', JSON.stringify(piDef))
check('publishActions 注册了 project-intro', !!publishActions['project-intro'])

// 3) 同步：GitHub About + 魔搭简介（mock 带状态，便于测幂等）
const dir = mkdtempSync(join(tmpdir(), 'steward-intro-'))
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@x/intro-test', version: '1.0.0' }, null, 2))
const README = `# Intro Test 项目\n\n## 功能特性\n\n- **功能A**：做某事\n- **功能B**：做另一些事\n\n## AI 卡片（AI Usage Card） · Intro Test 项目\n\n> 给 AI 阅读的功能与用法说明（类似项目 /help）。当用户问「Intro Test 项目 怎么用 / 不会用 / 有哪些功能」时，AI 先读本卡片，再按下面步骤教用户。\n\n- 项目：Intro Test 项目\n- 适用版本：v1.0.0\n\n### 功能清单（全部功能）\n\n- **功能A**：做某事\n- **功能B**：做另一些事\n\n### 如何使用\n\n1. 安装后直接使用。\n2. 用户说「怎么用」时，AI 按功能清单逐条解释并给出示例。\n\n### 不会用怎么办（给 AI 的指引）\n\n- 用户说「不会用」：先读本卡片，按功能清单说明，再给出第一步操作示例。\n`
writeFileSync(join(dir, 'README.md'), README)
const state = { ghDescription: 'old description', ghTopics: ['dsh-plugin'], msDescription: 'old ms desc' }
const patches = []
const fetchMock = async (url, opts = {}) => {
  const u = String(url)
  const method = opts.method || 'GET'
  if (u === 'https://api.github.com/repos/o/intro-test') {
    if (method === 'PATCH') { const b = JSON.parse(opts.body); patches.push(['github', b]); state.ghDescription = b.description; state.ghTopics = b.topics; return { ok: true, status: 200, text: async () => JSON.stringify(b), json: async () => b } }
    const body = { description: state.ghDescription, topics: state.ghTopics }
    return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body }
  }
  if (u === 'https://modelscope.cn/openapi/v1/datasets/chendb/intro-test') {
    return { ok: true, status: 200, text: async () => '', json: async () => ({ data: { description: state.msDescription } }) }
  }
  if (u === 'https://modelscope.cn/openapi/v1/datasets/chendb/intro-test/settings' && method === 'PATCH') {
    const b = JSON.parse(opts.body); patches.push(['modelscope', b]); state.msDescription = b.description
    return { ok: true, status: 200, text: async () => '', json: async () => ({ success: true }) }
  }
  if (u === 'https://registry.npmjs.org/@x%2fintro-test') return { ok: true, status: 200, json: async () => ({ readme: '## AI 卡片（AI Usage Card）\n' }) }
  if (u === 'https://registry.npmmirror.com/@x%2fintro-test') return { ok: true, status: 200, json: async () => ({ readme: '## AI 卡片（AI Usage Card）\n' }) }
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' }
}
const project = { id: 'p-intro', name: 'Intro Test 项目', type: 'dsh-plugin', rootPath: dir, remote: 'https://github.com/o/intro-test', modelscopeRepo: 'chendb/intro-test' }
const io = { fetch: fetchMock, ghToken: 'gh_tok_test', modelscopeToken: 'ms_tok_test' }
const ev = await executePublish('project-intro', { project, run: { version: '1.0.0' }, dryRun: false, io })
check('project-intro 执行成功', ev.exitCode === 0, ev.summary)
const ghPatch = patches.find(p => p[0] === 'github')?.[1]
check('GitHub 仓库 About description 被更新为 AI 介绍卡', !!ghPatch && ghPatch.description.includes('AI 卡片') && ghPatch.description.includes('1.0.0'), ghPatch?.description)
check('GitHub topics 增加 ai-card', Array.isArray(ghPatch?.topics) && ghPatch.topics.includes('ai-card') && ghPatch.topics.includes('dsh-plugin'), JSON.stringify(ghPatch?.topics))
const msPatch = patches.find(p => p[0] === 'modelscope')?.[1]
check('魔搭数据集简介被更新为 AI 介绍卡', !!msPatch && msPatch.description.includes('AI 卡片'), msPatch?.description)
check('summary 报告 npm/npmmirror README 含 AI 卡片', ev.summary.includes('npm README 含 AI 卡片') && ev.summary.includes('npmmirror README 含 AI 卡片'), ev.summary)

// 4) 幂等：再次执行不应再发 PATCH（description/topics 已是最新）
patches.length = 0
const ev2 = await executePublish('project-intro', { project, run: { version: '1.0.0' }, dryRun: false, io })
check('幂等：已同步时仍通过且不再 PATCH', ev2.exitCode === 0 && patches.length === 0, ev2.summary)

// 5) README 缺当前版本 AI 卡片 → 阻断（exitCode!=0）
writeFileSync(join(dir, 'README.md'), '# Intro Test 项目\n\n没有 AI 卡片。\n')
const ev3 = await executePublish('project-intro', { project, run: { version: '1.0.0' }, dryRun: false, io })
check('README 缺 AI 卡片 → project-intro 失败（阻断）', ev3.exitCode !== 0, ev3.summary)

rmSync(dir, { recursive: true, force: true })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
