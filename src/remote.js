// 远程源码支持：仅凭 GitHub 仓库 URL（无本地源码）完成检查/发布流水线。
// 快照缓存于 <dataDir>/remote-cache/<projectId>/<owner>-<repo>-<ref>/src-root，
// 默认 30 分钟内复用缓存；设置 GITHUB_TOKEN/GH_TOKEN 可访问私有仓库。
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

export class RemoteSource {
  constructor(store, opts = {}) {
    this.store = store
    this.cacheRoot = opts.cacheRoot || join(store.dataDir, 'remote-cache')
    this.fetchImpl = opts.fetch || globalThis.fetch
    this.token = opts.token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  }

  _headers() {
    const h = { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-project-steward' }
    if (this.token) h.Authorization = `Bearer ${this.token}`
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
    const info = parseGitHubRepo(project.rootPath)
    if (!info) throw err('REMOTE_UNSUPPORTED', `无法从 rootPath 解析 GitHub 仓库：${project.rootPath}（远程模式目前仅支持 github.com 公开/可授权仓库）`)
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
    renameSync(join(stampDir, entries[0]), srcRoot)
    writeFileSync(marker, JSON.stringify({ at: now(), owner: info.owner, repo: info.repo, ref, url, bytes: buf.length }, null, 2))
    return srcRoot
  }
}