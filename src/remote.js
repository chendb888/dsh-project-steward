// 远程源码支持：仅凭 GitHub 仓库 URL 或 npm 包 URL（无本地源码）完成检查/发布流水线。
// 快照缓存于 <dataDir>/remote-cache/<projectId>/<kind>-<name>-<ref>/src-root，
// 默认 30 分钟内复用缓存；设置 GITHUB_TOKEN/GH_TOKEN 可访问私有仓库，NPM_TOKEN 访问私有 npm 包。
import { spawnSync } from 'node:child_process'
import { mkdirSync, existsSync, readFileSync, rmSync, writeFileSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const now = () => new Date().toISOString()
const err = (code, message) => Object.assign(new Error(message), { code })

// 是否远程-only 项目：显式 sourceMode 或 rootPath 为 URL（兼容旧数据）
export function isRemote(project) {
  if (!project) return false
  if (project.sourceMode) return project.sourceMode === 'remote'
  return /^https?:\/\//i.test(String(project.rootPath || ''))
}

// https://github.com/<owner>/<repo>(.git) → { owner, repo }；非 GitHub 返回 null
export function parseGitHubRepo(url) {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([^\/\s]+)\/([^\/\s#?]+?)(?:\.git)?\/?$/i.exec(String(url || '').trim())
  return m ? { owner: m[1], repo: m[2] } : null
}

// npm 源 URL：
//   https://www.npmjs.com/package/<name>（/v/<version> 可选；<name> 可为 @scope/name）
//   https://registry.npmjs.org/<name>（/<version> 可选）
// → { name, version? }；非 npm 返回 null
export function parseNpmSource(url) {
  const raw = String(url || '').trim()
  if (!raw) return null
  let u
  try { u = new URL(raw) } catch { return null }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  let p
  try { p = decodeURIComponent(u.pathname) } catch { p = u.pathname }
  const seg = p.split('/').filter(Boolean)
  if (host === 'npmjs.com') {
    if (seg[0] !== 'package' || seg.length < 2) return null
    let name, idx
    if (seg[1].startsWith('@')) {
      if (seg.length < 3) return null
      name = seg[1] + '/' + seg[2]; idx = 3
    } else { name = seg[1]; idx = 2 }
    let version
    if (seg[idx] === 'v' && seg[idx + 1]) version = seg[idx + 1]
    return { name, ...(version ? { version } : {}) }
  }
  if (host === 'registry.npmjs.org') {
    if (seg.length < 1) return null
    let name, version
    if (seg[0].startsWith('@')) { if (seg.length < 2) return null; name = seg[0] + '/' + seg[1]; version = seg[2] }
    else { name = seg[0]; version = seg[1] }
    return { name, ...(version ? { version } : {}) }
  }
  return null
}

// 远程源类型：'github' | 'npm' | null
export function remoteSourceKind(project) {
  const root = String(project?.rootPath || '')
  if (parseGitHubRepo(root)) return 'github'
  if (parseNpmSource(root)) return 'npm'
  return null
}

// 同一项目的跨渠道身份键：GitHub owner/repo、npm 包名、短名、本地目录名
// 用于"从发布渠道导入/登记"去重，避免同一插件以 npm URL / GitHub URL / 本地克隆被登记多次。
function shortNameOf(name) {
  return String(name || '').toLowerCase().replace(/[（(][^)）]*[)）]/g, '').trim().split('/').pop()
}
export function projectIdentities(p) {
  const keys = new Set()
  if (!p) return keys
  for (const u of [p.rootPath, p.remote].filter(Boolean).map(String)) {
    const gh = parseGitHubRepo(u)
    if (gh) {
      const full = (gh.owner + '/' + gh.repo).toLowerCase()
      keys.add('github:' + full)
      keys.add('name:' + gh.repo.toLowerCase())
    }
    const npm = parseNpmSource(u)
    if (npm) {
      const nm = npm.name.toLowerCase()
      keys.add('npm:' + nm)
      keys.add('name:' + shortNameOf(npm.name))
      const m = /^@([^/]+)\/(.+)$/.exec(nm)
      if (m) keys.add('github:' + m[1] + '/' + m[2]) // scoped 包名与 GitHub owner/repo 通常一致
    }
  }
  const root = String(p.rootPath || '')
  if (root && !/^https?:\/\//i.test(root)) {
    const base = root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
    if (base) keys.add('name:' + base.toLowerCase())
  }
  const cleaned = String(p.name || '').toLowerCase().replace(/[（(][^)）]*[)）]/g, '').trim()
  if (cleaned) {
    const short = cleaned.split('/').pop()
    if (short) keys.add('name:' + short)
    if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(cleaned)) keys.add('github:' + cleaned)
    if (cleaned.startsWith('@')) keys.add('npm:' + cleaned)
  }
  return keys
}
export function sameProjectIdentity(a, b) {
  if (!a || !b) return false
  const ka = projectIdentities(a)
  for (const k of projectIdentities(b)) if (ka.has(k)) return true
  return false
}

// 从项目 / 快照 package.json 找出 GitHub 仓库 { owner, repo }（市场 PR、GitHub Release 等用）
export function githubRepoFor(project, snapshotRoot) {
  const direct = parseGitHubRepo(project?.rootPath) || parseGitHubRepo(project?.remote)
  if (direct) return direct
  try {
    const pkg = JSON.parse(readFileSync(join(snapshotRoot || project?.rootPath || '', 'package.json'), 'utf8'))
    const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
    if (repo) {
      const m = /github\.com[/:]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/i.exec(repo)
      if (m) return { owner: m[1], repo: m[2] }
    }
  } catch { /* 无 package.json 或无 repository */ }
  return null
}

export class RemoteSource {
  constructor(store, opts = {}) {
    this.store = store
    this.cacheRoot = opts.cacheRoot || join(store.dataDir, 'remote-cache')
    this.fetchImpl = opts.fetch || globalThis.fetch
    this.token = opts.token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN
    this.npmToken = opts.npmToken || process.env.NPM_TOKEN
  }

  _headers() {
    const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-project-steward' }
    if (this.token) h.Authorization = `Bearer ${this.token}`
    return h
  }

  _npmHeaders() {
    const h = { Accept: 'application/json', 'User-Agent': 'dsh-project-steward' }
    if (this.npmToken) h.Authorization = `Bearer ${this.npmToken}`
    return h
  }

  // 解析默认分支（API 不可达时回退 main→master 探测）
  async _resolveBranch(info) {
    try {
      const r = await this.fetchImpl(`https://api.github.com/repos/${info.owner}/${info.repo}`, { headers: this._headers() })
      if (r.ok) {
        const j = await r.json()
        if (j?.default_branch) return j.default_branch
      }
    } catch { /* 回退探测 */ }
    for (const b of ['main', 'master']) {
      try {
        const r = await this.fetchImpl(`https://github.com/${info.owner}/${info.repo}/archive/refs/heads/${b}.tar.gz`, { method: 'HEAD', headers: this._headers() })
        if (r.ok) return b
      } catch { /* 继续 */ }
    }
    throw err('REMOTE_FETCH_FAILED', `无法确定仓库 ${info.owner}/${info.repo} 的默认分支（main/master 均不可达；私有仓库请设置 GITHUB_TOKEN）`)
  }

  // 确保项目源码快照存在并返回本地根目录（异步；带缓存）
  async ensureSnapshot(project, { maxAgeMinutes = 30 } = {}) {
    const gh = parseGitHubRepo(project.rootPath)
    if (gh) return this._ensureGithubSnapshot(project, gh, maxAgeMinutes)
    const npm = parseNpmSource(project.rootPath)
    if (npm) return this._ensureNpmSnapshot(project, npm, maxAgeMinutes)
    throw err('REMOTE_UNSUPPORTED', `无法从 rootPath 解析远程源码：${project.rootPath}（远程模式支持 github.com 仓库 URL 或 npmjs.com 包 URL）`)
  }

  async _ensureGithubSnapshot(project, info, maxAgeMinutes) {
    const ref = project.remoteRef || (await this._resolveBranch(info))
    const stampDir = join(this.cacheRoot, project.id, `${info.owner}-${info.repo}-${ref}`)
    const srcRoot = join(stampDir, 'src-root')
    const marker = join(stampDir, '.snapshot.json')
    if (existsSync(marker) && existsSync(srcRoot)) {
      try {
        const meta = JSON.parse(readFileSync(marker, 'utf8'))
        if (Date.now() - Date.parse(meta.at) < maxAgeMinutes * 60000) return srcRoot
      } catch { /* 缓存损坏则重取 */ }
    }
    const url = project.remoteRef
      ? `https://github.com/${info.owner}/${info.repo}/archive/refs/tags/${project.remoteRef}.tar.gz`
      : `https://github.com/${info.owner}/${info.repo}/archive/refs/heads/${ref}.tar.gz`
    let r
    try {
      r = await this.fetchImpl(url, { headers: this.token ? { Authorization: `Bearer ${this.token}`, 'User-Agent': 'dsh-project-steward' } : { 'User-Agent': 'dsh-project-steward' } })
    } catch (e) { throw err('REMOTE_FETCH_FAILED', `下载仓库快照失败：${e.message || e}`) }
    if (!r.ok) {
      const hint = r.status === 404 || r.status === 401 ? '（仓库不存在或为私有：检查 URL，或设置 GITHUB_TOKEN）' : ''
      throw err('REMOTE_FETCH_FAILED', `下载仓库快照失败 HTTP ${r.status}${hint}`)
    }
    const buf = Buffer.from(await r.arrayBuffer())
    const extracted = this._extractSnapshot(stampDir, buf)
    writeFileSync(marker, JSON.stringify({ at: now(), source: 'github', owner: info.owner, repo: info.repo, ref, url, bytes: buf.length }, null, 2))
    return extracted
  }

  async _ensureNpmSnapshot(project, info, maxAgeMinutes) {
    const metaUrl = `https://registry.npmjs.org/${info.name.replace('/', '%2f')}`
    let meta
    try {
      const r = await this.fetchImpl(metaUrl, { headers: this._npmHeaders() })
      if (!r.ok) throw err('REMOTE_FETCH_FAILED', `读取 npm 包元数据失败 HTTP ${r.status}：${info.name}${r.status === 404 ? '（包不存在）' : ''}`)
      meta = await r.json()
    } catch (e) {
      if (e.code) throw e
      throw err('REMOTE_FETCH_FAILED', `读取 npm 包元数据失败：${e.message || e}`)
    }
    const distTags = meta['dist-tags'] || {}
    const want = project.remoteRef || info.version
    let version = want || distTags.latest
    if (want && distTags[want]) version = distTags[want] // want 是 dist-tag（如 latest/next）
    if (!version || !meta.versions || !meta.versions[version]) {
      throw err('REMOTE_NOT_FOUND', `npm 包 ${info.name} 没有版本 ${want || 'latest'}`)
    }
    const tarball = meta.versions[version].dist?.tarball
    if (!tarball) throw err('REMOTE_FETCH_FAILED', `npm 包 ${info.name}@${version} 缺少 tarball 地址`)
    const stampDir = join(this.cacheRoot, project.id, `npm-${info.name.replace(/^@/, '').replace(/\//g, '__')}-${version}`)
    const srcRoot = join(stampDir, 'src-root')
    const marker = join(stampDir, '.snapshot.json')
    if (existsSync(marker) && existsSync(srcRoot)) {
      try {
        const cached = JSON.parse(readFileSync(marker, 'utf8'))
        if (Date.now() - Date.parse(cached.at) < maxAgeMinutes * 60000) return srcRoot
      } catch { /* 缓存损坏则重取 */ }
    }
    let r
    try {
      r = await this.fetchImpl(tarball, { headers: { 'User-Agent': 'dsh-project-steward' } })
    } catch (e) { throw err('REMOTE_FETCH_FAILED', `下载 npm 包快照失败：${e.message || e}`) }
    if (!r.ok) throw err('REMOTE_FETCH_FAILED', `下载 npm 包快照失败 HTTP ${r.status}：${info.name}@${version}`)
    const buf = Buffer.from(await r.arrayBuffer())
    const extracted = this._extractSnapshot(stampDir, buf)
    writeFileSync(marker, JSON.stringify({ at: now(), source: 'npm', name: info.name, version, url: tarball, bytes: buf.length }, null, 2))
    return extracted
  }

  // 解压 tar.gz 快照：解出唯一顶层目录后改名为 src-root（GitHub 与 npm tarball 均适用）
  _extractSnapshot(stampDir, buf) {
    rmSync(stampDir, { recursive: true, force: true })
    mkdirSync(stampDir, { recursive: true })
    const tgz = join(stampDir, 'snapshot.tgz')
    writeFileSync(tgz, buf)
    // Windows 10+ 自带 tar.exe；解出唯一顶层目录后改名为 src-root
    const t = spawnSync('tar', ['-xzf', tgz, '-C', stampDir], { encoding: 'utf8', timeout: 300000 })
    if (t.status !== 0) throw err('REMOTE_EXTRACT_FAILED', `解压快照失败：${(t.stderr || t.stdout || '').slice(-500)}`)
    rmSync(tgz, { force: true })
    const entries = readdirSync(stampDir).filter(n => !n.startsWith('.'))
    if (entries.length !== 1) throw err('REMOTE_EXTRACT_FAILED', `快照顶层结构异常：${entries.join(', ')}`)
    const srcRoot = join(stampDir, 'src-root')
    renameSync(join(stampDir, entries[0]), srcRoot)
    return srcRoot
  }
}
