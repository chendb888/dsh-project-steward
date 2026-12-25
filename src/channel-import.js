// M16 · 从发布渠道扫描导入已上架商品（R33）。扫描平台（npm/GitHub/DSH市场），不扫本地硬盘。
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { genId, storeError } from './store.js'
import { sameProjectIdentity } from './remote.js'

const defaultFetch = (...a) => globalThis.fetch(...a)
const now = () => new Date().toISOString()

export class ChannelImport {
  constructor(service, opts = {}) {
    this.service = service
    this.store = service.store
    this.fetch = opts.fetch || defaultFetch
    this.account = opts.account || 'chendb888'
    this.scanRoots = opts.scanRoots || ['E:\\']
  }

  // 扫描发布渠道，发现已上架商品（不扫本地文件作为来源；本地仅用于匹配 rootPath）
  async scan(opts = {}) {
    const account = opts.account || this.account
    const roots = Array.isArray(opts.roots) && opts.roots.length ? opts.roots : this.scanRoots
    const found = []
    // npm：按维护者搜索
    try {
      const r = await this.fetch(`https://registry.npmjs.org/-/v1/search?text=maintainer:${account}&size=50`)
      const j = await r.json()
      for (const o of j.objects || []) {
        const p = o.package || {}
        if (p.name?.includes('0.0.0-stage') || p.version === '0.0.0-stage') continue
        found.push({ source: 'npm', channelId: 'ch-npmjs', name: p.name, version: p.version, url: p.links?.npm || `https://npmjs.com/package/${p.name}`, description: p.description || '', date: p.date })
      }
    } catch {}
    // GitHub：用户仓库
    try {
      const r = spawnSync('gh', ['api', `users/${account}/repos`, '--jq', '.[] | {name:.name,full_name:.full_name,url:.html_url,description:.description,pushed_at:.pushed_at,stars:.stargazers_count}', '--paginate'], { encoding: 'utf8', timeout: 30000 })
      if (r.status === 0) {
        for (const line of (r.stdout || '').split('\n').filter(Boolean)) {
          try { const g = JSON.parse(line); found.push({ source: 'github', channelId: 'ch-github', name: g.full_name, version: null, url: g.url, description: g.description || '', date: g.pushed_at, stars: g.stars }) } catch {}
        }
      }
    } catch {}
    // 魔搭（ModelScope）数据集：按账号扫描（公开 OpenAPI，匿名可读）
    try {
      const q = new URLSearchParams({ search: account, page_size: '20', page_number: '1' })
      const r = await this.fetch(`https://modelscope.cn/openapi/v1/datasets?${q}`)
      if (r && r.ok !== false) {
        const j = await r.json()
        const ds = j?.data?.datasets || j?.data?.Datasets || []
        for (const d of ds) {
          const id = d.id || (d.owner && d.repo_name ? `${d.owner}/${d.repo_name}` : '')
          if (!id) continue
          const owner = String(id).split('/')[0]
          if (owner.toLowerCase() !== String(account).toLowerCase()) continue // 只收自己账号的仓库
          if (String(id).split('/').pop() === '0.0.0-stage') continue
          found.push({ source: 'modelscope', channelId: 'ch-my28ymdk-83dd', name: id, version: null, url: `https://modelscope.cn/datasets/${id}`, description: d.description || d.display_name || '', date: d.last_modified || d.created_at, downloads: d.downloads })
        }
      }
    } catch {}
    // 去重（同名优先 npm）+ 标记已纳管
    const existing = this.service.listProjects()
    const seen = new Set()
    const candidates = []
    for (const f of found) {
      const key = f.name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const localRoot = this._matchLocal(f.name, roots)
      const matched = existing.find(p => sameProjectIdentity(p, { name: f.name, remote: f.url, rootPath: localRoot || f.url }))
      candidates.push({ ...f, alreadyRegistered: !!matched, matchedProjectId: matched?.id || null, localRoot })
    }
    return candidates
  }

  _matchLocal(name, roots = this.scanRoots) {
    const short = name.split('/').pop()
    for (const root of roots) {
      try {
        for (const d of readdirSync(root, { withFileTypes: true })) {
          if (d.isDirectory() && (d.name === short || d.name.includes(short) || short.includes(d.name))) {
            const full = join(root, d.name)
            if (existsSync(join(full, 'package.json')) || existsSync(join(full, '.git'))) return full
          }
        }
      } catch {}
    }
    return null
  }

  // 导入一个渠道商品为纳管项目 + 上架记录
  async importProduct(candidate, actor = 'user') {
    const rootPath = candidate.localRoot || candidate.url // 无本地源时用 remote URL（远程-only）
    let project = this.service.listProjects().find(p => sameProjectIdentity(p, { name: candidate.name, remote: candidate.url, rootPath: candidate.localRoot || candidate.url }))
    if (!project) {
      const type = candidate.source === 'npm' ? 'dsh-plugin' : candidate.source === 'modelscope' ? 'dsh-plugin' : 'research'
      project = await this.service.registerProject({ name: candidate.name, rootPath, type, remote: candidate.url, notes: candidate.description, tags: [candidate.source] }, actor)
    }
    // 记录版本（npm 有 version）
    let releaseId = null
    if (candidate.version) {
      const rel = await this.store.create('releases', { id: genId('rel'), projectId: project.id, runId: 'run-channel-import', version: candidate.version, changelog: candidate.description || ('imported ' + candidate.version), artifacts: [], releasedAt: candidate.date || now() }, actor, 'release-import').catch(() => null)
      releaseId = rel?.id
    }
    // 上架记录（listed）
    let listing = null
    if (releaseId && candidate.channelId) {
      const exists = this.store.list('listings').find(l => l.projectId === project.id && l.channelId === candidate.channelId && l.releaseId === releaseId)
      if (!exists) {
        listing = await this.service.listing.createListing({ projectId: project.id, channelId: candidate.channelId, releaseId }, actor).catch(() => null)
        if (listing) await this.service.listing.transitionListing(listing.id, 'submitted', { actor, note: '渠道导入', waive: true }).catch(() => {})
        if (listing) await this.service.listing.transitionListing(listing.id, 'listed', { actor, platformUrl: candidate.url, note: '已上架（渠道扫描导入）' }).catch(() => {})
      }
    }
    return { project, releaseId, listingId: listing?.id || null }
  }
}
