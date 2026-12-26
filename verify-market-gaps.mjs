// 「市场机会雷达 2.0」专项验证：打分 / 无数据不装 0 / npm 相关性过滤 / 默认细分去掉垃圾 tag
import { scoreNiche, npmRelevant } from './src/market/analyze.js'
import { StewardService } from './src/service.js'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1) 有数据 → 0–100 分，机会分 = 需求 ×（1 − 竞争/100）
const probe = { github: [{ stars: 1778 }, { stars: 1563 }, { stars: 1387 }, { stars: 999 }, { stars: 556 }], npm: [{ downloads: 799618 }], modelscope: [], notes: [] }
const s = scoreNiche(probe)
check('需求和竞争有真实分数（不再是 0）', s.demandScore === 84 && s.competitionScore === 65, JSON.stringify({ d: s.demandScore, c: s.competitionScore }))
check('机会分 = 需求 × (100 − 竞争)/100 = 29', s.opportunity === 29, String(s.opportunity))
check('判定为「竞争激烈」（0–29 区间）', s.grade === '竞争激烈' && /避开正面/.test(s.action || ''), s.grade + '：' + s.action)
check('依据写出原始数字（GitHub ★6,283、npm 月下载 799,618）', /★6,283/.test(s.demandEvidence) && /799,618/.test(s.demandEvidence), s.demandEvidence)
check('竞争依据写头部第 1 名 star', /★1,778/.test(s.competitionEvidence), s.competitionEvidence)

// 2) 没有数据 → 「数据不足」而不是把缺失当 0
const s0 = scoreNiche({ github: [], npm: [], modelscope: [], notes: ['GitHub: API rate limit exceeded'] })
check('无数据 → 数据不足，demandScore 留空（不是 0 分）', s0.grade === '数据不足' && s0.demandScore === undefined && s0.competitionScore === undefined && s0.opportunity === 0, JSON.stringify({ g: s0.grade, d: s0.demandScore }))
check('无数据时把限流原因写进依据', /rate limit/i.test(s0.basis || ''), s0.basis)

// 3) npm 模糊搜索的相关性过滤
check('npm 相关：assistant-ui 被排除（与 insurance claim 无关）', npmRelevant('open-source typescript react library for ai assistants', 'insurance claim assistant') === false)
check('npm 相关：ej2-kanban 通过（命中 kanban + board）', npmRelevant('the kanban board is an efficient way to visualize the workflow', 'project board kanban') === true)
check('npm 相关：dsh-plugin-* 通过', npmRelevant('dsh plugin catalog', 'dsh plugin') === true)
check('npm 相关：cargo-ai（无 insurance）被排除', npmRelevant('cargo platform cli', 'cargo insurance') === false)

// 4) 默认细分：去掉 github/npm/dsh/看板 这类项目 tag
const dir = mkdtempSync(join(tmpdir(), 'steward-gaps-'))
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0' }))
const svc = new StewardService({ dataDir: mkdtempSync(join(tmpdir(), 'steward-gaps-data-')), dryRun: true })
await svc.registerProject({ name: 'x', type: 'dsh-plugin', rootPath: dir, tags: ['npm', 'github', 'dsh', '看板'] }, 'user')
const ns = svc.market._defaultNiches()
check('默认细分不含 github/npm/dsh/看板 这类垃圾词', !ns.some(n => ['github', 'npm', 'dsh', '看板'].includes(n)), ns.join(' | '))
check('默认细分含有意义的方向', ns.includes('dsh plugin') && ns.includes('insurance claim assistant'), ns.join(' | '))

// 5) gaps() 端到端（mock）：写入新字段
svc.market.fetch = async url => {
  const u = String(url)
  if (u.includes('api.github.com/search/repositories')) return { json: async () => ({ items: [{ full_name: 'a/b', html_url: 'https://github.com/a/b', stargazers_count: 40, pushed_at: '2026-01-01' }] }) }
  if (u.includes('registry.npmjs.org/-/v1/search')) return { json: async () => ({ objects: [] }) }
  if (u.includes('api.npmjs.org/downloads')) return { json: async () => ({ downloads: 0 }) }
  if (u.includes('modelscope.cn/openapi/v1/datasets?')) return { ok: true, json: async () => ({ data: { datasets: [] } }) }
  return { ok: true, json: async () => ({}) }
}
const gaps = await svc.market.gaps([], 'user', { niches: ['insurance claim assistant'], limit: 1 })
check('gaps() 返回新字段（demandScore/competitionScore/grade/action）', gaps.length === 1 && typeof gaps[0].demandScore === 'number' && !!gaps[0].grade, JSON.stringify({ d: gaps[0]?.demandScore, g: gaps[0]?.grade }))

rmSync(dir, { recursive: true, force: true })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
