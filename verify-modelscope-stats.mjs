// 魔搭（ModelScope）统计口径专项验证：采集适配器 + 汇总/趋势/分渠道/商品列表/网站作品展示 全链路联动。
// 不触碰真实台账：临时 dataDir + 注入 mock fetch。
import assert from 'node:assert/strict'
import { StewardService } from './src/service.js'
import { adapters, modelscopeRepoFromUrl } from './src/collectors/index.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dataDir = mkdtempSync(join(tmpdir(), 'steward-ms-stats-'))
let fails = 0
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`)
  if (!cond) fails++
}

// 1) URL 解析
check('解析魔搭数据集地址', modelscopeRepoFromUrl('https://modelscope.cn/datasets/chendb/dsh-project-steward') === 'chendb/dsh-project-steward')
check('解析 www.modelscope.cn 地址', modelscopeRepoFromUrl('https://www.modelscope.cn/datasets/chendb/dsh-project-steward') === 'chendb/dsh-project-steward')
check('非魔搭地址 → null', modelscopeRepoFromUrl('https://github.com/a/b') === null)

// 2) 采集适配器：mock 魔搭 OpenAPI 响应
assert.ok(adapters['model-community'], '存在 model-community 适配器')
let calledUrl = ''
const fakeFetch = async url => {
  calledUrl = url
  if (String(url).includes('modelscope.cn')) {
    return { ok: true, json: async () => ({ success: true, data: { downloads: 7, likes: 2, id: 'chendb/dsh-project-steward', file_size: 0 } }) }
  }
  throw new Error('unexpected url ' + url)
}
const res = await adapters['model-community'].fetch([{ id: 'lst-x', platformUrl: 'https://modelscope.cn/datasets/chendb/dsh-project-steward' }], null, { fetch: fakeFetch })
check('调用的是魔搭 OpenAPI 数据集详情接口', calledUrl === 'https://modelscope.cn/openapi/v1/datasets/chendb/dsh-project-steward', calledUrl)
check('写入 cumulative downloads=7', res.metrics['lst-x']?.downloads === 7, JSON.stringify(res.metrics['lst-x']))
check('写入 likes=2（stars/modelscopeLikes）', res.metrics['lst-x']?.stars === 2 && res.metrics['lst-x']?.modelscopeLikes === 2)
check('不写 downloadsYesterday 增量（只给 0）', res.metrics['lst-x']?.downloadsYesterday === 0)

// 3) 端到端：采集 → 台账 → 汇总/趋势/列表/网站 全链路（mock fetch：npm/npmmirror range 返回空窗口，DSH市场索引 1 条）
const rangeFetch = async url => {
  if (String(url).includes('modelscope.cn')) return fakeFetch(url)
  if (String(url).includes('registry.npmjs.org') || String(url).includes('registry.npmmirror.com')) return { ok: true, json: async () => ({ downloads: [] }) }
  if (String(url).includes('awesome-dsh-plugin.com')) return { ok: true, json: async () => ({ plugins: [] }) }
  return { ok: true, json: async () => ({}) }
}
const svc = new StewardService({ dataDir, dryRun: true, io: { fetch: rangeFetch }, fetch: rangeFetch, publishIo: { fetch: rangeFetch, ghToken: '' }, collectIntervalMinutes: 60 })
// 避免任何真实网络：market/docs 等模块构造后统一注入 mock
svc.market.fetch = rangeFetch
svc.market.discover = async () => []
svc.pipeline.publishIo = { fetch: rangeFetch, ghToken: '' }
const p = await svc.registerProject({ name: 'ms-stats-test', type: 'dsh-plugin', rootPath: dataDir, remote: 'https://github.com/chendb888/dsh-project-steward', notes: '@chendb888/dsh-project-steward' }, 'user')
// 渠道：npm + 魔搭 + DSH市场（市场快照 = 同口径参考，不应重复计入）
const npmCh = await svc.listing.registerChannel({ name: 'npm', category: 'npm-registry', url: 'https://www.npmjs.com/package/@chendb888/dsh-project-steward' }, 'user')
const msCh = await svc.listing.registerChannel({ name: '魔搭社区（ModelScope）', category: 'model-community', url: 'https://modelscope.cn/datasets/chendb/dsh-project-steward' }, 'user')
const mktCh = await svc.listing.registerChannel({ name: 'DSH市场', category: 'plugin-market', url: 'https://awesome-dsh-plugin.com' }, 'user')
const today = new Date().toISOString().slice(0, 10)
const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
await svc.ops.addMetric({ projectId: p.id, channelId: npmCh.id, date: yday, metrics: { downloads: 100, downloadsRaw: 100, downloadsYesterday: 10 } }, 'user', 'collector')
await svc.ops.addMetric({ projectId: p.id, channelId: npmCh.id, date: today, metrics: { downloads: 100, downloadsRaw: 100, downloadsYesterday: 10 } }, 'user', 'collector')
await svc.ops.addMetric({ projectId: p.id, channelId: mktCh.id, date: today, metrics: { downloads: 100, marketDownloads: 100 } }, 'user', 'collector')
// 魔搭昨日快照 5 → 今日 7（增量 2）
await svc.ops.addMetric({ projectId: p.id, channelId: msCh.id, date: yday, metrics: { downloads: 5, downloadsRaw: 5, downloadsYesterday: 0, stars: 1, modelscopeLikes: 1 } }, 'user', 'collector')
await svc.ops.addMetric({ projectId: p.id, channelId: msCh.id, date: today, metrics: { downloads: 7, downloadsRaw: 7, downloadsYesterday: 0, stars: 2, modelscopeLikes: 2 } }, 'user', 'collector')

// 上架状态（网站作品展示只展示 listed 商品）
const rel = await svc.store.create('releases', { id: 'rel-ms-test', projectId: p.id, runId: 'run-ms-test', version: '1.0.0', changelog: 'user', artifacts: [], releasedAt: new Date().toISOString() }, 'user', 'user')
const lch = await svc.listing.createListing({ projectId: p.id, channelId: msCh.id, releaseId: rel.id }, 'user')
await svc.listing.transitionListing(lch.id, 'submitted', { actor: 'user' })
await svc.listing.transitionListing(lch.id, 'listed', { actor: 'user' })

const sum = svc.storeSummary()
check('汇总：魔搭计入 downloadsCumulative（不是 100+100）', sum.perProject[0].downloadsCumulative === 107, JSON.stringify({ cur: sum.perProject[0].downloadsCumulative }))
check('汇总：DSH市场不计入合计', JSON.stringify(sum.perProject[0].channels.map(c => [c.channelId, c.countedInTotal])) === JSON.stringify([[npmCh.id, true], [msCh.id, true], [mktCh.id, false]]))
check('汇总：魔搭渠道在分渠道明细中（顺序 npm → 魔搭 → DSH市场）', sum.perProject[0].channels.map(c => c.channelId).join(',') === [npmCh.id, msCh.id, mktCh.id].join(','))
const msRow = sum.perProject[0].channels.find(c => c.channelId === msCh.id)
check('汇总：魔搭明细 downloads=7 / 昨日=0 / 点赞=2', msRow.downloads === 7 && msRow.downloadsYesterday === 0 && msRow.stars === 2, JSON.stringify(msRow))

const trend = await svc.statsTrend({ days: 7 })
check('趋势：summary 含 modelscope 字段与魔搭累计', trend.summary.modelscope !== undefined && trend.summary.modelscopeCumulative === 7, JSON.stringify({ s: trend.summary.modelscope, c: trend.summary.modelscopeCumulative }))
const lastRow = trend.series.find(r => r.date === yday)
const prevRow = trend.series.find(r => r.date === trend.dates[Math.max(0, trend.dates.indexOf(yday) - 1)])
check('趋势：每日行含 modelscope 字段', lastRow && typeof lastRow.modelscope === 'number', JSON.stringify(lastRow))
// 相邻两日快照 → 增量 2；只有单次观测的日期记 0（不臆造）
check('趋势：昨日为昨日快照 5，单次观测不臆造增量（记 0）', lastRow.modelscope === 0, JSON.stringify({ yday, ms: lastRow?.modelscope, prev: prevRow?.modelscope }))

// 向前填充：给同一项目「昨天之前」补一条 6 天前的快照（值 1），跨 5 天未采集也不断档 → 昨日的增量 = 5 - 1 = 4
await svc.ops.addMetric({ projectId: p.id, channelId: msCh.id, date: new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10), metrics: { downloads: 1, downloadsRaw: 1, downloadsYesterday: 0, stars: 0, modelscopeLikes: 0 } }, 'user', 'collector')
// statsTrend 有 10 分钟内存缓存（真实场景由采集器写指标后清空）；这里新加了一条快照，先清缓存再看结果
svc._trendCache = null
const trend2 = await svc.statsTrend({ days: 7 })
const lastRow2 = trend2.series.find(r => r.date === yday)
check('趋势：前进填充（6 天前累计 1，昨日 5 → 昨日新增 4，单次采集间隔不丢增量）', lastRow2.modelscope === 4, JSON.stringify({ ms: lastRow2?.modelscope }))
const rec = svc.website.showcase().items.find(i => i.id === p.id)
check('网站作品展示：下载合计不重复计入 DSH市场快照', rec.downloads === 107, JSON.stringify({ d: rec.downloads }))

// 4) 路由全链路：/api/projects 的 metrics.downloads 口径不重复计入 DSH市场；/api/summary /api/trend 走同一 service
const routes = []
const ctx = { effect: fn => fn(), webServer: { register: ({ path, handler }) => { routes.push({ path, handler }); return () => {} } } }
const { registerRoutes } = await import('./src/routes.js')
registerRoutes(ctx, svc)
const call = (p, method = 'GET') => { const r = routes.find(x => x.path === p); let out = ''; const res = { writeHead() {}, end(s) { out = s } }; return Promise.resolve(r.handler({ url: 'http://localhost' + p, method, headers: {}, on() {}, [Symbol.asyncIterator]: async function* () {} }, res)).then(() => JSON.parse(out)) }
const pj = await call('/project-steward/api/projects')
const pjItem = pj.projects.find(x => x.id === p.id)
check('路由 /api/projects：metrics.downloads = npm100 + 魔搭7（不含 DSH市场快照 100）', pjItem.metrics.downloads === 107, JSON.stringify(pjItem.metrics))
const sm = await call('/project-steward/api/summary')
const smItem = sm.perProject.find(x => x.projectId === p.id)
check('路由 /api/summary：downloadsCumulative=107 且魔搭行 countedInTotal=true', smItem.downloadsCumulative === 107 && smItem.channels.find(c => c.channelId === msCh.id).countedInTotal === true)
rmSync(dataDir, { recursive: true, force: true })
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)













