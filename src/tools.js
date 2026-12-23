// 项目管家 · M9 Agent Tools（06§2）。三面共用 schemas.inputs 校验。
// 后续任务（release/listing/channel/ops/market）向 buildTools 追加。
import { inputs } from './schemas.js'
import { buildPipelineTools } from './pipeline-tools.js'
import { buildListingTools } from './listing-tools.js'
import { buildOpsTools } from './ops-tools.js'
import { buildMarketTools } from './market/tools.js'
import { buildDocsTools } from './docs-tools.js'
import { buildWebsiteTools } from './website-tools.js'

const ok = data => ({ ok: true, data })
const fail = e => ({ ok: false, error: { code: e.code || 'ERROR', message: String(e.message || e) } })
const guard = (schema, args, fn) => {
  const parsed = schema.safeParse(args || {})
  if (!parsed.success) return fail({ code: 'INVALID_INPUT', message: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') })
  return Promise.resolve(fn(parsed.data)).then(ok, fail)
}

export function buildTools(service) {
  return [
    {
      name: 'steward_list',
      description: '列出纳管的项目（可按 type/stage/tag 筛选）。只读。',
      parameters: { type: 'object', properties: { type: { type: 'string' }, stage: { type: 'string' }, tag: { type: 'string' } }, additionalProperties: false },
      execute: async args => ok(service.listProjects(args || {})),
    },
    {
      name: 'steward_get',
      description: '获取单个项目详情。只读。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'], additionalProperties: false },
      execute: async args => {
        const p = service.getProject(args.projectId)
        return p ? ok(p) : fail({ code: 'NOT_FOUND', message: `项目 ${args.projectId} 不存在` })
      },
    },
    {
      name: 'steward_register',
      description: '登记一个项目进管家。本地项目传 rootPath=本地路径；远程-only 项目（无本地源码）传 rootPath=GitHub 仓库 URL 或 npm 包 URL（如 https://www.npmjs.com/package/<name>）即可，检查与发布基于自动拉取的源码快照执行。',
      parameters: { type: 'object', properties: { name: { type: 'string' }, rootPath: { type: 'string' }, type: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' }, remote: { type: 'string' }, remoteRef: { type: 'string' }, sourceMode: { type: 'string', enum: ['local', 'remote'] } }, required: ['name', 'type'], additionalProperties: false },
      execute: async args => guard(inputs.registerProject, args, d => service.registerProject(d, 'agent')),
    },
    {
      name: 'steward_scan',
      description: '扫描用户选定的目录，提出候选项目（不落盘，由用户勾选纳管）。只读。',
      parameters: { type: 'object', properties: { roots: { type: 'array', items: { type: 'string' } }, exclude: { type: 'array', items: { type: 'string' } } }, required: ['roots'], additionalProperties: false },
      execute: async args => ok(service.scanCandidates(args.roots, { exclude: args.exclude })),
    },
    {
      name: 'steward_deploy_all',
      description: '一键部署全市场：把选中的项目（projectIds；或 projectId 单个；缺省=全部项目）部署/上架到当前全部 active 渠道（npm 发布、npmmirror 镜像核验、GitHub、DSH 市场…），自动创建上架记录并刷新运营数据。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, projectIds: { type: 'array', items: { type: 'string' } }, version: { type: 'string' }, dryRun: { type: 'boolean' } }, additionalProperties: false },
      execute: async args => guard(inputs.deployAll, args, d => service.deployAll(d, 'agent')),
    },
    {
      name: 'steward_versions',
      description: '列出一个项目的版本历史（npm 已发布版本 + 台账 release，含版本更新说明、当前版本、npm 最新版本）。只读。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, limit: { type: 'integer' } }, required: ['projectId'], additionalProperties: false },
      execute: async args => guard(inputs.versions, args, d => service.listVersions(d.projectId, { limit: d.limit })),
    },
    {
      name: 'steward_rollback',
      description: '跨版本回滚：把项目的各渠道 latest 切回指定版本（npm dist-tag latest → 该版本、npmmirror 校验、GitHub Release 标为 Latest、DSH市场跟随 npm），需填写 reason。G4 级操作。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, version: { type: 'string' }, reason: { type: 'string' }, dryRun: { type: 'boolean' } }, required: ['projectId', 'version', 'reason'], additionalProperties: false },
      execute: async args => guard(inputs.rollback, args, d => service.rollbackVersion(d, 'agent')),
    },
    {
      name: 'steward_fill_version_notes',
      description: '某个版本缺少更新说明时自动补全：GitHub Release notes → 相邻版本之间的 git/GitHub 提交记录 → 兜底占位，写入台账 release.changelog。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, version: { type: 'string' } }, required: ['projectId', 'version'], additionalProperties: false },
      execute: async args => guard(inputs.versionNotes, args, d => service.fillVersionNotes(d, 'agent')),
    },
    {
      name: 'steward_set_version_notes',
      description: '手动编辑某个版本的更新说明（写入台账 release.changelog；无 release 记录则补建）。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, version: { type: 'string' }, notes: { type: 'string' } }, required: ['projectId', 'version', 'notes'], additionalProperties: false },
      execute: async args => guard(inputs.versionNotesEdit, args, d => service.setVersionNotes(d, 'agent')),
    },
    {
      name: 'steward_ai_card',
      description: '读取项目的 AI 卡片（功能说明 / 用法卡片，相当于 /help）。用户问某个项目「怎么用 / 不会用 / 有哪些功能」时，先调用本工具读取卡片，再按卡片教用户操作。只读。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'], additionalProperties: false },
      execute: async args => guard(inputs.aiCardGet, args, d => service.getAiCard(d)),
    },
    {
      name: 'steward_set_ai_card',
      description: '保存项目的 AI 卡片（功能说明）；发布新版本前必须更新卡片并把 version 设为该版本（发布前门禁 ai-card 会检查）。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, card: { type: 'string' }, version: { type: 'string' } }, required: ['projectId', 'card'], additionalProperties: false },
      execute: async args => guard(inputs.aiCardSet, args, d => service.saveAiCard(d, 'agent')),
    },
    {
      name: 'steward_overview',
      description: '全店概览：项目计数/阶段分布/异常聚合/最近活动。只读。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ok(service.overview()),
    },
    ...buildPipelineTools(service),
    ...buildListingTools(service),
    ...buildOpsTools(service),
    ...buildMarketTools(service),
    ...buildDocsTools(service),
    ...buildWebsiteTools(service),
  ]
}

export function registerStewardTools(ctx, service) {
  const disposers = []
  const defaultOutput = {
    schema: { type: 'object' },
    render: (_args, value) => {
      const v = value && value.ok === false ? `❌ ${value.error?.code || 'ERROR'}: ${value.error?.message || ''}` : JSON.stringify(value?.data ?? value, null, 2)
      return [{ type: 'text', text: String(v).slice(0, 4000) }]
    },
  }
  for (const tool of buildTools(service)) {
    disposers.push(ctx.tools.register({ output: defaultOutput, ...tool }))
  }
  return () => { for (const d of disposers) { try { d() } catch {} } }
}
