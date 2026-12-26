// 魔搭全功能同步专项验证（mock fetch，不联网、不碰真实台账）：
// 竞品发现（npm/GitHub/魔搭三源 + 去重 + 排除自身）→ 竞品对比（热度/下载口径）→ 市场空白（魔搭供给）
// → 渠道说明规则（model-community 核对/补齐）→ 渠道扫描导入（魔搭）。
import assert from 'node:assert/strict'
import { StewardService } from './src/service.js'
import { discoverCompetitors } from './src/market/discover.js'
import { CHANNEL_RULES } from './src/docs.js'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dataDir = mkdtempSync(join(tmpdir(), 'steward-ms-features-'))
let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// ---------- 1) 竞品发现：三源合并 + 排除自身 ----------
{
  const selfP = { id: 'p-self', name: '项目管家', type: 'dsh-plugin', remote: 'https://github.com/chendb888/dsh-project-steward', notes: 'npm 包名 @chendb888/dsh-project-steward' }
  const fake = async url => {
    const u = String(url)
    if (u.includes('registry.npmjs.org/-/v1/search')) return { json: async () => ({ objects: [
      { package: { name: '@chendb888/dsh-project-steward', description: 'self', links: { npm: 'https://npmjs.com/package/@chendb888/dsh-project-steward' }, keywords: [], date: '2026-01-01', publisher: { username: 'chendb888' } } },
      { package: { name: 'npm-competitor', description: 'c', links: { npm: 'https://npmjs.com/package/npm-competitor' }, keywords: [], date: '2026-01-01', publisher: { username: 'other' } } },
    ] }) }
    if (u.includes('api.github.com/search/repositories')) return { json: async () => ({ items: [
      { full_name: 'other/gh-competitor', html_url: 'https://github.com/other/gh-competitor', stargazers_count: 12, forks_count: 3, owner: { login: 'other' }, description: 'c', topics: [], pushed_at: '2026-01-02' },
    ] }) }
    if (u.startsWith('https://modelscope.cn/openapi/v1/datasets?')) return { json: async () => ({ data: { total_count: 2, datasets: [
      { id: 'chendb/dsh-project-steward', downloads: 0, likes: 0, description: 'self', last_modified: '2026-12-25' },
      { id: 'other/ms-competitor', downloads: 33, likes: 4, description: 'ms', last_modified: '2026-12-01' },
    ] } }) }
    return { json: async () => ({}) }
  }
  const selfP2 = { ...selfP, notes: selfP.notes + ' 魔搭 https://modelscope.cn/datasets/chendb/dsh-project-steward' }
  const comps = await discoverCompetitors(selfP2, { fetch: fake })
  const urls = comps.map(c => c.url)
  check('竞品发现：包含 npm / GitHub / 魔搭 三个来源', urls.some(u => u.includes('npmjs.com/package/npm-competitor')) && urls.some(u => u.includes('github.com/other/gh-competitor')) && urls.some(u => u.includes('modelscope.cn/datasets/other/ms-competitor')), urls.join(' | '))
  const msC = comps.find(c => c.url.includes('modelscope.cn'))
  check('魔搭竞品带 downloads=33 / stars(likes)=4 / 更新时间', msC && msC.downloads === 33 && msC.stars === 4 && msC.lastUpdate === '2026-12-01', JSON.stringify(msC))
  check('自身魔搭仓库被排除（不把自己当竞品）', !comps.some(c => c.name.includes('dsh-project-steward') || c.url.includes('chendb/dsh-project-steward')))
  // 魔搭接口失败不影响其它来源
  const onlyFailMs = await discoverCompetitors(selfP2, { fetch: async u => { if (String(u).includes('modelscope')) throw new Error('network'); const r = await fake(u); return r } })
  check('魔搭搜索失败时降级（npm/GitHub 结果仍在）', onlyFailMs.length === 2 && onlyFailMs.every(c => !c.url.includes('modelscope')), onlyFailMs.map(c => c.name).join(','))
}

// ---------- 2) 竞品对比：三源结果 + 热度口径（GitHub stars + 魔搭 likes；DSH市场不计入） ----------
const mock = async url => {
  const u = String(url)
  if (u.includes('registry.npmjs.org/-/v1/search')) return { json: async () => ({ objects: [{ package: { name: 'npm-competitor', description: 'c', links: { npm: 'https://npmjs.com/package/npm-competitor' }, keywords: [], date: '2026-01-01', publisher: { username: 'other' } } }] }) }
  if (u.includes('api.github.com/search/repositories')) return { json: async () => ({ items: [{ full_name: 'other/gh-competitor', html_url: 'https://github.com/other/gh-competitor', stargazers_count: 12, forks_count: 3, owner: { login: 'other' }, description: 'c', topics: [], pushed_at: '2026-01-02' }] }) }
  if (u.startsWith('https://modelscope.cn/openapi/v1/datasets?')) return { json: async () => ({ data: { total_count: 1, datasets: [{ id: 'other/ms-competitor', downloads: 33, likes: 4, description: 'ms', last_modified: '2026-12-01' }] } }) }
  if (u.includes('registry.npmjs.org/npm-competitor')) return { json: async () => ({ readme: '# npm competitor' }) }
  if (u.includes('raw.githubusercontent.com')) return { ok: false }
  if (u.includes('/openapi/v1/datasets/other/ms-competitor')) return { json: async () => ({ data: { readme: '# ms competitor' } }) }
  return { ok: true, json: async () => ({}) }
}
const svc = new StewardService({ dataDir, dryRun: true, fetch: mock, publishIo: { fetch: mock, ghToken: '' } })
svc.market.fetch = mock
const root = mkdtempSync(join(tmpdir(), 'steward-ms-proj-'))
writeFileSync(join(root, 'README.md'), '# 项目管家\n\n## 功能特性\n- **看板**：任务看板，实时进度与依赖 DAG。\n- **定时运营采集**：下载/浏览/克隆统计，定时自动采集。\n- **市场情报**：竞品扫描对比、市场空白发现。\n\n## 如何使用\n\n在 DSH 对话中打开「店铺」页签，或让 AI 运行 steward_deploy_all 一键部署全市场。\n', 'utf8')
writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@chendb888/dsh-project-steward', version: '0.2.19', description: '管家插件', keywords: ['steward'] }, null, 2), 'utf8')
const p = await svc.registerProject({ name: '项目管家', type: 'dsh-plugin', rootPath: root, remote: 'https://github.com/chendb888/dsh-project-steward', notes: 'npm 包名 @chendb888/dsh-project-steward 魔搭 https://modelscope.cn/datasets/chendb/dsh-project-steward' }, 'user')
const ghCh = await svc.listing.registerChannel({ name: 'GitHub', category: 'source-repo' }, 'user')
const msCh = await svc.listing.registerChannel({ name: '魔搭社区（ModelScope）', category: 'model-community', url: 'https://modelscope.cn/datasets/chendb/dsh-project-steward' }, 'user')
const today = new Date().toISOString().slice(0, 10)
await svc.ops.addMetric({ projectId: p.id, channelId: ghCh.id, date: today, metrics: { stars: 6, downloads: 0 } }, 'user', 'collector')
await svc.ops.addMetric({ projectId: p.id, channelId: msCh.id, date: today, metrics: { downloads: 10, downloadsRaw: 10, stars: 2, modelscopeLikes: 2, downloadsYesterday: 0 } }, 'user', 'collector')
const report = await svc.market.compare(p.id, 'user')
const rComps = report.competitors || []
check('竞品对比：报告含三个来源的竞品', rComps.some(c => c.url.includes('npmjs.com')) && rComps.some(c => c.url.includes('github.com')) && rComps.some(c => c.url.includes('modelscope.cn')), rComps.map(c => c.name).join(','))
check('竞品对比：魔搭竞品保留 downloads/likes', (rComps.find(c => c.url.includes('modelscope.cn')) || {}).downloads === 33 && (rComps.find(c => c.url.includes('modelscope.cn')) || {}).stars === 4)
check('竞品对比：npm 竞品没有 star/download 字段（不填 0 假装没有）', rComps.find(c => c.url.includes('npmjs.com/package/npm-competitor'))?.stars === undefined)
check('竞品对比：dimensions 含 stars 维度', report.dimensions.stars !== undefined, JSON.stringify(report.dimensions))
check('竞品对比：热度 = 我的 (6 GitHub stars + 2 魔搭 likes)=8 / 竞品 star 值中位数（4,12 → 8）→ 1', report.dimensions.popularity === 1, JSON.stringify(report.dimensions))
check('竞品对比：摘要提到 npm / GitHub / 魔搭', /npm/.test(report.summary) && /GitHub/.test(report.summary) && /魔搭/.test(report.summary), report.summary)
check('竞品对比：功能矩阵首行 downloads = 我的下载合计（npm/npmmirror 无 + 魔搭 10）', report.featureComparison?.matrix?.[0]?.downloads === 10, JSON.stringify(report.featureComparison?.matrix?.[0]))

// ---------- 3) 市场空白：新架构打分（需求热度/竞争强度/机会分） ----------
const gaps = await svc.market.gaps([], 'user', { niches: ['dsh plugin'], limit: 1 })
check('市场空白：新架构打分（demandScore/competitionScore/gapScore 0–100）', gaps.length === 1 && Number.isFinite(gaps[0].demandScore) && Number.isFinite(gaps[0].competitionScore) && gaps[0].gapScore === Math.round(gaps[0].demandScore * (100 - gaps[0].competitionScore) / 100) && !!gaps[0].grade, JSON.stringify({ d: gaps[0].demandScore, c: gaps[0].competitionScore, o: gaps[0].gapScore, grade: gaps[0].grade }))
check('市场空白：需求依据含魔搭前 5 下载量', /魔搭前 5 下载 33/.test(gaps[0].demandEvidence || ''), gaps[0]?.demandEvidence)
check('市场空白：证据含魔搭竞品', (gaps[0].evidence || []).some(e => /modelscope/.test(e.url || '')), JSON.stringify((gaps[0].evidence || []).map(e => e.name)))

// ---------- 4) 渠道说明规则：model-community ----------
const rule = CHANNEL_RULES['model-community']
check('渠道说明规则含 model-community（readme/description/license）', !!rule && JSON.stringify(rule.materials) === JSON.stringify(['readme', 'description', 'license']), JSON.stringify(rule))
const docsCh = svc.store.get('channels', msCh.id)
const chk = svc.docs.channelCheck(p.id, msCh.id)
check('魔搭渠道说明核对：README 通过、license 识别（缺 LICENSE 时 missing 含 license）', chk.items.find(i => i.key === 'readme').ok === true && chk.missing.includes('license'), JSON.stringify(chk.missing))
srvc: {
  const done = svc.docs.docCompleteChannel(p.id, msCh.id)
  check('魔搭渠道说明补齐：生成 LICENSE(MIT)', done.done.some(x => /LICENSE/.test(x)), JSON.stringify(done.done))
  const chk2 = svc.docs.channelCheck(p.id, msCh.id)
  check('补齐后魔搭渠道说明核对无缺项', chk2.missing.length === 0, JSON.stringify(chk2.missing))
}

// ---------- 5) 渠道扫描导入：魔搭账号仓库被发现 ----------
const msScan = await svc.channelImport.scan({ account: 'chendb', roots: [root] })
check('渠道扫描：发现魔搭仓库（source=modelscope, channelId 指向魔搭渠道）', msScan.some(c => c.source === 'modelscope' && c.channelId === 'ch-my28ymdk-83dd' && c.name === 'chendb/dsh-project-steward'), JSON.stringify(msScan.filter(c => c.source === 'modelscope').map(c => c.name)))
check('渠道扫描：魔搭仓库被标记已纳管（同名项目已存在）', msScan.find(c => c.source === 'modelscope')?.alreadyRegistered === true)

rmSync(dataDir, { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)

