// M3 · release_* Agent 工具（06§2）。集成时由 lead 并入 buildTools。
import { inputs } from './schemas.js'

const ok = data => ({ ok: true, data })
const fail = e => ({ ok: false, error: { code: e.code || 'ERROR', message: String(e.message || e) } })
const guard = (schema, args, fn) => {
  const p = schema.safeParse(args || {})
  if (!p.success) return fail({ code: 'INVALID_INPUT', message: p.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') })
  return Promise.resolve(fn(p.data)).then(ok, fail)
}
const need = service => { if (!service.pipeline) throw { code: 'NOT_READY', message: 'pipeline 未挂载' }; return service.pipeline }

export function buildPipelineTools(service) {
  return [
    {
      name: 'steward_release_start',
      description: '发起全自动发布 run（版本缺省：远程项目取源码快照版本，本地项目自动 bump patch）。dryRun 缺省走配置。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, version: { type: 'string' }, templateId: { type: 'string' }, dryRun: { type: 'boolean' }, allowRegression: { type: 'boolean' }, reason: { type: 'string' } }, required: ['projectId'], additionalProperties: false },
      execute: async args => guard(inputs.releaseStart, args, d => need(service).startRun(d, 'agent')),
    },
    {
      name: 'steward_release_auto',
      description: '一键发布上架：发起 run 并自动顺序执行全部步骤（遇阻断/需人工回填的 manual 步骤停下），发布成功后自动创建/迁移对应渠道的上架记录。远程-only 项目（GitHub 仓库 URL / npm 包 URL）无需本地代码。',
      parameters: { type: 'object', properties: { projectId: { type: 'string' }, version: { type: 'string' }, templateId: { type: 'string' }, dryRun: { type: 'boolean' }, allowRegression: { type: 'boolean' }, reason: { type: 'string' } }, required: ['projectId'], additionalProperties: false },
      execute: async args => guard(inputs.releaseAuto, args, async d => {
        const p = need(service)
        const run = await p.startRun(d, 'agent')
        for (let i = 0; i < 64; i++) {
          const cur = p.getRun(run.id)
          if (['blocked', 'done', 'cancelled'].includes(cur.status)) break
          const next = cur.steps.find(s => s.status === 'pending')
          if (!next) break
          try { await p.executeStep(run.id, next.name, { confirm: true }, 'agent') } catch (e) { try { await p.executeStep(run.id, next.name, { confirm: true }, 'agent') } catch { break } }
          if (next.kind === 'manual') break
        }
        return { run: p.getRun(run.id), listings: service.store.list('listings').filter(l => l.projectId === d.projectId) }
      }),
    },
    {
      name: 'steward_release_step',
      description: '执行 run 的某步骤（全自动默认放行；谨慎模式需 confirm）。',
      parameters: { type: 'object', properties: { runId: { type: 'string' }, stepName: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['runId', 'stepName'], additionalProperties: false },
      execute: async args => guard(inputs.releaseStep, args, d => need(service).executeStep(d.runId, d.stepName, { confirm: d.confirm }, 'agent')),
    },
    {
      name: 'steward_release_manual',
      description: '回填 manual 步骤结果（passed/failed + note）。',
      parameters: { type: 'object', properties: { runId: { type: 'string' }, stepName: { type: 'string' }, result: { type: 'string', enum: ['passed', 'failed'] }, note: { type: 'string' } }, required: ['runId', 'stepName', 'result', 'note'], additionalProperties: false },
      execute: async args => guard(inputs.releaseManual, args, d => need(service).completeManualStep(d.runId, d.stepName, d.result, d.note, 'agent')),
    },
    {
      name: 'steward_release_waive',
      description: '豁免某失败步骤（G4，必填 reason）。',
      parameters: { type: 'object', properties: { runId: { type: 'string' }, stepName: { type: 'string' }, reason: { type: 'string' } }, required: ['runId', 'stepName', 'reason'], additionalProperties: false },
      execute: async args => guard(inputs.releaseWaive, args, d => need(service).waiveStep(d.runId, d.stepName, d.reason, 'agent')),
    },
    {
      name: 'steward_release_cancel',
      description: '取消 run（必填 reason，项目阶段回退 developing）。',
      parameters: { type: 'object', properties: { runId: { type: 'string' }, reason: { type: 'string' } }, required: ['runId', 'reason'], additionalProperties: false },
      execute: async args => guard(inputs.releaseCancel, args, d => need(service).cancelRun(d.runId, d.reason, 'agent')),
    },
  ]
}
