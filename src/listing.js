// M5 · Listing 上架状态机 + 渠道 CRUD（03§7.3/§7.4 / 17§7）。
import { listingTransitions, channelTransitions, Listing, Channel } from './schemas.js'
import { genId, storeError } from './store.js'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { githubRepoFor } from './remote.js'

const now = () => new Date().toISOString()
const ACTIVE = ['submitted', 'reviewing', 'listed']

export class ListingMgr {
  constructor(service) { this.service = service; this.store = service.store }

  // ---- listing ----
  async createListing({ projectId, channelId, releaseId }, actor = 'agent') {
    const project = this.service.getProject(projectId)
    if (!project) throw storeError('NOT_FOUND', `项目 ${projectId} 不存在`)
    const channel = this.store.get('channels', channelId)
    if (!channel) throw storeError('NOT_FOUND', `渠道 ${channelId} 不存在`)
    // R38：定制私有项目（给保险公司等客户，非对外）不得上架公共渠道
    const PUBLIC_CATEGORIES = ['npm-registry', 'mirror', 'source-repo', 'plugin-market', 'game-store']
    if (project.distribution === 'custom-private' && PUBLIC_CATEGORIES.includes(channel.category)) {
      throw storeError('CUSTOM_NOT_PUBLIC', `「${project.name}」是定制私有项目（非对外），不能上架公共渠道 ${channel.name}；仅可私有交付`)
    }
    const release = this.store.get('releases', releaseId)
    if (!release || release.projectId !== projectId) throw storeError('INVALID_INPUT', 'release 不存在或不属于该项目')
    if (this.store.list('listings').some(l => l.projectId === projectId && l.channelId === channelId && l.releaseId === releaseId)) throw storeError('DUPLICATE', '该 project×channel×release 已有上架记录')
    const listing = {
      id: genId('lst'), projectId, channelId, releaseId, status: 'draft',
      materials: (channel.materialTemplate || []).map(m => ({ key: m.key, ok: false })),
      history: [], createdAt: now(), updatedAt: now(),
    }
    return this.store.create('listings', Listing.parse(listing), actor, 'listing-create')
  }

  async checkMaterials(listingId, actor = 'agent') {
    const l = this.store.get('listings', listingId)
    if (!l) throw storeError('NOT_FOUND', `listing ${listingId} 不存在`)
    const channel = this.store.get('channels', l.channelId)
    const project = this.service.getProject(l.projectId)
    const tpl = channel?.materialTemplate || []
    const states = tpl.map(m => {
      const prev = l.materials.find(x => x.key === m.key)
      const ref = prev?.ref
      let ok = false
      if (m.kind === 'file') ok = !!ref && existsSync(join(project.rootPath, ref))
      else if (m.kind === 'text' || m.kind === 'url') ok = !!ref && String(ref).trim().length > 0
      else if (m.kind === 'bool') ok = ref === true || ref === 'true'
      return { key: m.key, ok, ref, checkedAt: now() }
    })
    return this.store.update('listings', listingId, d => { d.materials = states; d.updatedAt = now() }, actor, 'materials-check')
  }

  async transitionListing(listingId, to, { actor = 'agent', note, platformUrl, waive } = {}) {
    const l = this.store.get('listings', listingId)
    if (!l) throw storeError('NOT_FOUND', `listing ${listingId} 不存在`)
    const allowed = listingTransitions[l.status] || []
    if (!allowed.includes(to)) throw storeError('ILLEGAL_TRANSITION', `上架不允许 ${l.status} → ${to}`)
    if (to === 'submitted') {
      const channel = this.store.get('channels', l.channelId)
      const required = (channel?.materialTemplate || []).filter(m => m.required)
      const missing = required.filter(m => !l.materials.find(x => x.key === m.key && x.ok))
      if (missing.length && !waive) throw storeError('INVALID_INPUT', `required 材料缺项：${missing.map(m => m.key).join(',')}（或 waive）`)
    }
    if ((to === 'delisted') && !note) throw storeError('INVALID_INPUT', '下架需 note（G3）')
    const from = l.status
    const updated = await this.store.update('listings', listingId, d => {
      d.status = to; d.updatedAt = now()
      if (platformUrl) d.platformUrl = platformUrl
      d.history.push({ from, to, at: now(), actor, note })
    }, actor, 'listing-transition', note)
    if (to === 'listed') {
      await this.service.transitionStage(l.projectId, 'listed', actor, '首次上架').catch(() => {})
      await this.store.create('events', { id: genId('ev'), projectId: l.projectId, listingId, kind: 'milestone', severity: 'info', text: `上架成功：${l.channelId}`, at: now() }, actor, 'milestone').catch(() => {})
      this.service._broadcast({ type: 'steward/listing-listed', listingId, projectId: l.projectId, channelId: l.channelId })
    }
    return updated
  }

  // 发布流水线收尾：按 auto-publish 步骤结果自动建/迁移 listing（"一键上架"）
  //   evidence.published → submitted → listed（平台即时生效）
  //   evidence.submitted → 只到 submitted（市场 PR 等待审核）
  async autoListFromPublish({ project, channel, release, action, evidence, rootPath, actor = 'agent' }) {
    let listing = this.store.list('listings').find(l => l.projectId === project.id && l.channelId === channel.id && l.releaseId === release.id)
    if (!listing) listing = await this.createListing({ projectId: project.id, channelId: channel.id, releaseId: release.id }, actor)
    if (['submitted', 'reviewing', 'listed'].includes(listing.status)) return { listingId: listing.id, status: listing.status }
    await this._autoFillMaterials(listing.id, { project, release, rootPath, action, evidence })
    await this.checkMaterials(listing.id, actor)
    const fresh = this.store.get('listings', listing.id)
    const ch = this.store.get('channels', listing.channelId)
    const required = (ch?.materialTemplate || []).filter(m => m.required)
    const missing = required.filter(m => !fresh.materials.find(x => x.key === m.key && x.ok))
    if (missing.length) {
      await this.store.create('events', { id: genId('ev'), projectId: project.id, listingId: listing.id, kind: 'notice', severity: 'warn', text: `自动上架暂停：渠道「${ch?.name || channel.id}」缺少必需材料 ${missing.map(m => m.key).join(',')}`, at: now() }, actor, 'auto-listing').catch(() => {})
      return { listingId: listing.id, status: 'draft', missing: missing.map(m => m.key) }
    }
    await this.transitionListing(listing.id, 'submitted', { actor, note: `自动上架（${action}：${evidence.summary}）` })
    const platformUrl = this._platformUrl({ project, channel: ch || channel, release, action, evidence, rootPath })
    if (evidence.submitted) return { listingId: listing.id, status: 'submitted', platformUrl }
    const done = await this.transitionListing(listing.id, 'listed', { actor, platformUrl, note: '自动上架（发布流水线）' })
    return { listingId: listing.id, status: done.status, platformUrl }
  }

  _platformUrl({ project, channel, release, action, evidence, rootPath }) {
    let pkg = null
    try { pkg = JSON.parse(readFileSync(join(rootPath, 'package.json'), 'utf8')) } catch { /* 无 package.json */ }
    const repo = githubRepoFor(project, rootPath)
    if (action === 'npm-publish') return pkg?.name ? `https://www.npmjs.com/package/${pkg.name}` : channel.url
    if (action === 'mirror-verify') return pkg?.name ? `https://npmmirror.com/package/${pkg.name}` : channel.url
    if (action === 'modelscope-sync') {
      if (evidence?.command && /^https?:\/\/modelscope\.cn/.test(evidence.command)) return evidence.command
      return channel.url || 'https://modelscope.cn'
    }
    if (action === 'github-push' || action === 'github-release') {
      if (evidence?.command && /^https?:\/\/github\.com/.test(evidence.command)) return evidence.command
      return repo ? `https://github.com/${repo.owner}/${repo.repo}` : channel.url
    }
    if (action === 'market-pr' && evidence?.outputTail) {
      try { const u = JSON.parse(evidence.outputTail).url; if (u) return u } catch { /* 非 JSON */ }
    }
    return channel.url
  }

  _guessMaterial(item, { project, release, rootPath, pkg, action, evidence }) {
    if (!item) return undefined
    const key = String(item.key || '').toLowerCase()
    if (item.kind === 'file') {
      const candidates = [
        [/readme/, ['README.md', 'readme.md', 'README']],
        [/changelog|change/, ['CHANGELOG.md', 'changelog.md']],
        [/licen[sc]e/, ['LICENSE', 'LICENSE.md', 'LICENSE.txt']],
        [/icon/, ['icon.svg', 'icon.png']],
        [/locale|i18n|lang/, ['locale/zh.json', 'locale/en.json']],
        [/cover|screenshot|image/, ['docs/images/cover.png', 'cover.png']],
        [/package\.json|manifest/, ['package.json']],
      ]
      for (const [re, list] of candidates) if (re.test(key)) return list.find(p => existsSync(join(rootPath, p)))
      return undefined
    }
    if (item.kind === 'url') {
      if (/repo|github|source/.test(key)) {
        const repo = githubRepoFor(project, rootPath)
        return repo ? `https://github.com/${repo.owner}/${repo.repo}` : (project.remote || undefined)
      }
      if (/home|site/.test(key)) return pkg?.homepage || project.remote || undefined
      return project.remote || undefined
    }
    if (item.kind === 'bool') {
      if (/license/.test(key)) return existsSync(join(rootPath, 'LICENSE')) || existsSync(join(rootPath, 'LICENSE.md')) || existsSync(join(rootPath, 'LICENSE.txt'))
      if (/icon/.test(key)) return existsSync(join(rootPath, 'icon.svg')) || existsSync(join(rootPath, 'icon.png'))
      if (/readme/.test(key)) return existsSync(join(rootPath, 'README.md'))
      if (/locale|i18n/.test(key)) return existsSync(join(rootPath, 'locale'))
      return undefined
    }
    // text
    if (/desc|intro/.test(key)) return pkg?.description || pkg?.meta?.description || project.notes || undefined
    if (/version/.test(key)) return release.version
    if (/keyword|tag/.test(key)) return Array.isArray(pkg?.keywords) && pkg.keywords.length ? pkg.keywords.join(',') : undefined
    if (/package|name|title/.test(key)) return pkg?.name || project.name
    if (/url|link/.test(key)) return project.remote || undefined
    return undefined
  }

  async _autoFillMaterials(listingId, { project, release, rootPath, action, evidence }) {
    const listing = this.store.get('listings', listingId)
    const channel = this.store.get('channels', listing.channelId)
    const tpl = channel?.materialTemplate || []
    let pkg = null
    try { pkg = JSON.parse(readFileSync(join(rootPath, 'package.json'), 'utf8')) } catch { /* 无 package.json */ }
    const existing = listing.materials && listing.materials.length ? listing.materials : tpl.map(m => ({ key: m.key, ok: false }))
    const states = existing.map(st => {
      const item = tpl.find(m => m.key === st.key)
      if (st.ref !== undefined && st.ref !== '' && st.ref !== null) return st
      const ref = this._guessMaterial(item, { project, release, rootPath, pkg, action, evidence })
      if (ref === undefined) return st
      let ok = false
      if (item?.kind === 'file') ok = existsSync(join(rootPath, String(ref)))
      else if (item?.kind === 'bool') ok = ref === true || ref === 'true'
      else ok = !!String(ref).trim()
      return { ...st, ref, ok, checkedAt: now() }
    })
    await this.store.update('listings', listingId, d => { d.materials = states; d.updatedAt = now() }, 'agent', 'materials-autofill')
    return states
  }

  // ---- channel CRUD ----
  listChannels(filter) {
    let arr = this.store.list('channels')
    if (filter?.category) arr = arr.filter(c => c.category === filter.category)
    if (filter?.status) arr = arr.filter(c => c.status === filter.status)
    if (filter?.appliesToType) arr = arr.filter(c => (c.appliesToTypes || []).includes(filter.appliesToType))
    return arr
  }
  getChannel(id) { return this.store.get('channels', id) }

  async registerChannel(input, actor = 'user') {
    if (this.store.list('channels').some(c => c.name === input.name)) throw storeError('DUPLICATE', `渠道名已存在：${input.name}`)
    const ch = { id: genId('ch'), name: input.name, category: input.category, status: 'active', source: 'user', materialTemplate: input.materialTemplate || [], credentialRef: input.credentialRef || null, url: input.url, appliesToTypes: input.appliesToTypes || [], activatedAt: now() }
    return this.store.create('channels', Channel.parse(ch), actor, 'channel-add')
  }

  async updateChannel(id, patch, actor = 'user') {
    const before = this.store.get('channels', id)
    if (!before) throw storeError('NOT_FOUND', `渠道 ${id} 不存在`)
    const categoryChanged = patch.category && patch.category !== before.category
    const updated = await this.store.update('channels', id, d => { Object.assign(d, patch) }, actor, 'channel-update')
    if (categoryChanged) this.service._broadcast({ type: 'steward/channel-category-changed', channelId: id, recheck: true })
    return updated
  }

  async removeChannel(id, reason, actor = 'user') {
    if (!reason) throw storeError('INVALID_INPUT', '软删除需 reason（G4）')
    const ch = this.store.get('channels', id)
    if (!ch) throw storeError('NOT_FOUND', `渠道 ${id} 不存在`)
    const active = this.store.list('listings').filter(l => l.channelId === id && ACTIVE.includes(l.status))
    if (active.length) throw storeError('ILLEGAL_TRANSITION', `渠道有 ${active.length} 个 active 上架，须先 delist 再删除`)
    return this.store.update('channels', id, d => { d.status = 'removed'; d.removedAt = now(); d.removeReason = reason }, actor, 'channel-remove', reason)
  }

  async importCandidates(candidateIds, candidatesPath, actor = 'user') {
    let candidates = []
    try { candidates = JSON.parse(readFileSync(candidatesPath, 'utf8')).candidates || [] } catch { throw storeError('NOT_FOUND', '候选库不可读') }
    const imported = []
    for (const cid of candidateIds) {
      const cand = candidates.find(c => c.id === cid)
      if (!cand) throw storeError('NOT_FOUND', `候选 ${cid} 不存在`)
      if (cand.grade === 'X') throw storeError('INVALID_INPUT', `候选 ${cid} 超出范围（内容类），拒绝导入`)
      if (this.store.list('channels').some(c => c.name === cand.name)) continue // 幂等
      const ch = { id: genId('ch'), name: cand.name, category: cand.category, status: 'candidate', source: 'catalog', grade: cand.grade, activationCondition: cand.activationCondition, url: cand.url, appliesToTypes: cand.appliesToTypes || [], materialTemplate: [] }
      imported.push(await this.store.create('channels', Channel.parse(ch), actor, 'channel-import'))
    }
    return imported
  }
}
