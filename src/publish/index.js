// M3 · auto-publish 对外发布执行链（07）。默认 dry-run（安全）；真实执行需显式 enable + 凭据。
// 远程-only 项目（GitHub / npm 源快照）同样可以执行真实发布与市场 PR：快照目录即发布工作区。
// 每动作返回 Evidence；结果可驱动 listing 迁移（pipeline._maybeComplete 读取 published/submitted 标记）。
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRemote, remoteSourceKind, githubRepoFor, parseGitHubRepo } from '../remote.js'

const now = () => new Date().toISOString()
const ev = (summary, extra = {}) => ({ kind: 'command', summary, at: now(), ...extra })
const sleep = ms => new Promise(r => setTimeout(r, ms))

function defaultRunCmd(cmd, args, cwd) {
  try {
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 300000, shell: false })
    const out = ((r.stdout || '') + (r.stderr || '')).slice(-4096)
    return { code: r.status ?? 1, out }
  } catch (e) { return { code: 1, out: String(e.message || e) } }
}

function readPkg(root) {
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) } catch { return null }
}

// 读取 GitHub token：环境变量优先，其次 gh CLI 的凭据（gh auth token）
export function defaultGhToken() {
  const t = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (t) return t
  try {
    const r = spawnSync('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 15000 })
    if (r.status === 0 && (r.stdout || '').trim()) return r.stdout.trim()
  } catch { /* 无 gh */ }
  return null
}

// 测试注入优先：io.ghToken 存在时用它（null 表示无凭据），否则走环境变量 / gh CLI
function resolveGhToken(io) {
  if (io && Object.prototype.hasOwnProperty.call(io, 'ghToken')) return io.ghToken || null
  return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN) || defaultGhToken()
}

async function ghApi(fetchImpl, token, path, { method = 'GET', body, raw = false } = {}) {
  const headers = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'User-Agent': 'dsh-project-steward' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body) headers['Content-Type'] = 'application/json'
  let r
  try {
    r = await fetchImpl(`https://api.github.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  } catch (e) {
    return { ok: false, status: 0, text: String(e.message || e), json: null }
  }
  const text = await r.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* raw 内容非 JSON */ }
  return { ok: r.ok, status: r.status, text, json }
}

async function npmVersionExists(fetchImpl, name, version) {
  try {
    const r = await fetchImpl(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${encodeURIComponent(version)}`, { headers: { 'User-Agent': 'dsh-project-steward' } })
    return r.ok
  } catch { return false }
}

const ymlQuote = s => "'" + String(s || '').replace(/\r?\n/g, ' ').replace(/'/g, "''").replace(/\s+/g, ' ').trim() + "'"
const ensurePeriod = s => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return /[.!?。！？]$/.test(t) ? t : t + '.' }

// 构造 awesome-dsh-plugin 条目 YAML（沿用已有条目的 category / 可选字段）
function buildMarketEntry(project, pkg, repo, existingContent) {
  const url = `https://github.com/${repo.owner}/${repo.repo}`
  const name = `${repo.owner}/${repo.repo}`
  const existingCat = /^category:\s*([a-z0-9-]+)\s*$/m.exec(existingContent || '')?.[1]
  const category = existingCat || (pkg?.dsh?.client ? 'ui' : 'tools')
  const meta = pkg?.meta || {}
  const en = ensurePeriod(pkg?.description || meta.description || project.notes || project.name)
  const zh = ensurePeriod(meta.description || pkg?.description || project.notes || project.name)
  const lines = [`url: ${url}`, `name: ${name}`, `category: ${category}`, 'description:', `  en: ${ymlQuote(en)}`]
  if (zh) lines.push(`  zh: ${ymlQuote(zh)}`)
  // 保留已有条目里可选 icon/tarball 行
  for (const key of ['icon', 'tarball']) {
    const m = new RegExp(`^${key}:\\s*(\\S+)\\s*$`, 'm').exec(existingContent || '')
    if (m && !lines.some(l => l.startsWith(key + ':'))) lines.push(`${key}: ${m[1]}`)
  }
  return { content: lines.join('\n') + '\n', name, url, category }
}

// 向 awesome-dsh-plugin 提交/更新条目 PR（需要 GitHub token；gh CLI 登录亦可）
async function marketPr({ project, run, root, io, fetchImpl, token }) {
  if (!token) return ev('market-pr：缺少 GitHub 凭据（请 gh auth login 或设置 GITHUB_TOKEN）', { exitCode: 1 })
  const repo = githubRepoFor(project, root)
  if (!repo) return ev('market-pr：无法确定 GitHub 仓库（需项目 remote/rootPath 为 GitHub 仓库，或 package.json repository 指向 GitHub）', { exitCode: 1 })
  const pkg = readPkg(root)
  if (!pkg || !pkg.dsh?.bundle) return ev('market-pr：快照不是 DSH 插件（package.json 缺少 dsh.bundle），跳过市场投稿', { exitCode: 0, skipped: true })
  const UP = 'awesome-dsh-plugin/awesome-dsh-plugin'
  const file = `${repo.owner}__${repo.repo}.yml`
  const path = `/repos/${UP}/contents/data/plugins/${file}`
  const up = await ghApi(fetchImpl, token, path, { raw: true })
  const existing = up.ok ? up.text : null
  const entry = buildMarketEntry(project, pkg, repo, existing)
  if (existing && existing.trim() === entry.content.trim()) {
    return ev(`market-pr：市场条目已是最新（${entry.name} @ ${run.version}）`, { exitCode: 0, skipped: true, published: true })
  }
  const me = await ghApi(fetchImpl, token, '/user')
  if (!me.ok || !me.json?.login) return ev(`market-pr：读取 GitHub 用户失败 HTTP ${me.status}`, { exitCode: 1, outputTail: me.text?.slice?.(0, 300) })
  const login = me.json.login
  const fork = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin`)
  if (!fork.ok) {
    const f = await ghApi(fetchImpl, token, `/repos/${UP}/forks`, { method: 'POST', body: {} })
    if (!f.ok && f.status !== 202) return ev(`market-pr：创建 fork 失败 HTTP ${f.status}`, { exitCode: 1, outputTail: f.text?.slice?.(0, 300) })
    for (let i = 0; i < 15; i++) {
      await sleep(io.marketForkWaitMs ?? 2000)
      const chk = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin`)
      if (chk.ok) break
    }
  }
  const ref = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin/git/ref/heads/main`)
  if (!ref.ok || !ref.json?.object?.sha) return ev(`market-pr：读取 fork 的 main 失败 HTTP ${ref.status}`, { exitCode: 1, outputTail: ref.text?.slice?.(0, 300) })
  const mainSha = ref.json.object.sha
  const branch = `steward-market-${repo.repo}-${String(run.version).replace(/[^0-9a-zA-Z.-]/g, '-')}`.slice(0, 60)
  let branchRef = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin/git/ref/heads/${branch}`)
  if (!branchRef.ok) {
    const mk = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin/git/refs`, { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: mainSha } })
    if (!mk.ok) return ev(`market-pr：创建分支 ${branch} 失败 HTTP ${mk.status}`, { exitCode: 1, outputTail: mk.text?.slice?.(0, 300) })
  }
  const cur = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin/contents/data/plugins/${file}?ref=${encodeURIComponent(branch)}`)
  const body = { message: `market: ${existing ? 'update' : 'add'} ${entry.name} (${run.version})`, content: Buffer.from(entry.content, 'utf8').toString('base64'), branch }
  if (cur.ok && cur.json?.sha) body.sha = cur.json.sha
  const put = await ghApi(fetchImpl, token, `/repos/${login}/awesome-dsh-plugin/contents/data/plugins/${file}`, { method: 'PUT', body })
  if (!put.ok) return ev(`market-pr：写入市场条目失败 HTTP ${put.status}`, { exitCode: 1, outputTail: put.text?.slice?.(0, 300) })
  const open = await ghApi(fetchImpl, token, `/repos/${UP}/pulls?head=${encodeURIComponent(login + ':' + branch)}&state=open`)
  let pr = Array.isArray(open.json) ? open.json[0] : null
  if (!pr) {
    const created = await ghApi(fetchImpl, token, `/repos/${UP}/pulls`, {
      method: 'POST',
      body: {
        title: `${existing ? 'Update' : 'Add'} ${entry.name}${run.version ? ' ' + run.version : ''}`,
        head: `${login}:${branch}`,
        base: 'main',
        body: `Automated market entry ${existing ? 'update' : 'submission'} from project-steward for ${entry.url} (version ${run.version}).`,
      },
    })
    if (!created.ok) return ev(`market-pr：创建 PR 失败 HTTP ${created.status}`, { exitCode: 1, outputTail: created.text?.slice?.(0, 400) })
    pr = created.json
  }
  return ev(`market-pr：市场 PR ${existing ? '更新' : '提交'}成功 ${pr?.html_url || ''}`, {
    exitCode: 0, submitted: true, command: `gh pr ${pr?.html_url}`, outputTail: JSON.stringify({ pr: pr?.number, url: pr?.html_url }),
  })
}

// 创建一个 GitHub Release（远程 GitHub 源发布用；tag 已存在则跳过）
async function githubRelease({ run, root, io, fetchImpl, token, project }) {
  const repo = githubRepoFor(project, root)
  if (!repo) return ev('github-release：无法确定 GitHub 仓库', { exitCode: 1 })
  if (!token) return ev('github-release：缺少 GitHub 凭据（请 gh auth login 或设置 GITHUB_TOKEN）', { exitCode: 1 })
  const tag = `v${run.version}`
  const exists = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases/tags/${encodeURIComponent(tag)}`)
  if (exists.ok) return ev(`github-release：Release ${tag} 已存在，跳过创建`, { exitCode: 0, skipped: true, published: true, command: `https://github.com/${repo.owner}/${repo.repo}/releases/tag/${tag}` })
  let notes = `Release ${run.version}`
  try {
    const cl = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
    const idx = cl.indexOf(run.version)
    if (idx >= 0) notes = cl.slice(idx, idx + 3000).trim() || notes
  } catch { /* 无 CHANGELOG 用默认 */ }
  const r = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases`, {
    method: 'POST',
    body: { tag_name: tag, name: tag, body: notes, draft: false, prerelease: false },
  })
  if (!r.ok) return ev(`github-release：创建 ${tag} 失败 HTTP ${r.status}`, { exitCode: 1, outputTail: r.text?.slice?.(0, 400) })
  return ev(`github-release：已创建 ${tag}`, { exitCode: 0, published: true, command: r.json?.html_url || tag })
}

export const publishActions = {
  'npm-publish': { channelCategory: 'npm-registry', label: 'npm 发布' },
  'mirror-verify': { channelCategory: 'mirror', label: '镜像同步核验' },
  'github-push': { channelCategory: 'source-repo', label: 'GitHub 推送' },
  'github-release': { channelCategory: 'source-repo', label: 'GitHub Release' },
  'market-pr': { channelCategory: 'plugin-market', label: '市场 PR 提交/更新' },
  'itch-butler': { channelCategory: 'game-store', label: 'itch butler 上传' },
  'docker-push': { channelCategory: 'container-registry', label: 'Docker 推送' },
  'web-deploy': { channelCategory: 'web-deploy', label: 'Web 部署' },
}

// opts: { project, run, channel, dryRun=true, credentials?, io? }
export async function executePublish(action, { project, run, channel, dryRun = true, credentials, io = {} } = {}) {
  const meta = publishActions[action]
  if (!meta) return ev(`未知发布动作 ${action}`, { exitCode: 1 })
  // 受保护实例守卫
  if (channel?.readOnly) {
    const e = ev(`受保护实例只读，拒绝发布动作 ${action}`, { exitCode: 1 })
    e.code = 'ILLEGAL_ON_PROTECTED'
    return e
  }
  if (dryRun) {
    return ev(`[dry-run] ${meta.label}：${project.name}@${run.version}（未真实执行）`, { exitCode: 0, command: `${action} ${project.name}@${run.version}`, dryRun: true })
  }
  const runCmd = io.runCmd || defaultRunCmd
  const fetchImpl = io.fetch || globalThis.fetch
  const root = project.rootPath
  const remote = isRemote(project)

  if (action === 'npm-publish') {
    const pkg = readPkg(root)
    if (pkg?.name && String(pkg.name).startsWith('@local/')) {
      return ev(`npm-publish：package.json 的 name=${pkg.name} 是开发名（@local/…），请改为发布名再发布`, { exitCode: 1 })
    }
    if (pkg && run.version && pkg.version !== run.version) {
      if (remote) {
        // 远程快照：把发布版本对齐 run.version（只改缓存快照，不触碰用户仓库）
        pkg.version = run.version
        writeFileSync(join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n', 'utf8')
      } else {
        return ev(`npm-publish：package.json 版本 ${pkg.version} ≠ 目标版本 ${run.version}`, { exitCode: 1 })
      }
    }
    if (pkg?.name && run.version && await npmVersionExists(fetchImpl, pkg.name, run.version)) {
      return ev(`npm-publish：npm 上已存在 ${pkg.name}@${run.version}，跳过重复发布`, { exitCode: 0, skipped: true, published: true, command: `npm view ${pkg.name}@${run.version}` })
    }
    const args = ['publish', '--registry=https://registry.npmjs.org', '--access=public']
    if (remote) args.push('--ignore-scripts')
    const r = runCmd('npm', args, root)
    return ev(`npm publish ${r.code === 0 ? '成功' : '失败'}`, { exitCode: r.code, outputTail: r.out, command: 'npm ' + args.join(' '), ...(r.code === 0 ? { published: true } : {}) })
  }
  if (action === 'mirror-verify') {
    const pkg = readPkg(root)
    if (!pkg?.name || !run?.version) return ev('mirror-verify：缺少 package.json name/version', { exitCode: 1 })
    const url = `https://registry.npmmirror.com/${pkg.name.replace('/', '%2f')}/${encodeURIComponent(run.version)}`
    const attempts = io.mirrorAttempts ?? 4
    const delay = io.mirrorDelayMs ?? 4000
    let last = null
    for (let i = 0; i < attempts; i++) {
      try {
        const r = await fetchImpl(url, { headers: { 'User-Agent': 'dsh-project-steward' } })
        last = r.status
        if (r.ok) return ev(`mirror-verify：镜像已同步 ${pkg.name}@${run.version}`, { exitCode: 0, published: true, command: url })
      } catch (e) { last = String(e.message || e) }
      if (i < attempts - 1) await sleep(delay)
    }
    return ev(`mirror-verify：镜像尚未同步 ${pkg.name}@${run.version}（${last}）`, { exitCode: 1, command: url })
  }
  if (action === 'github-push') {
    if (!remote) {
      const r = runCmd('git', ['push'], root)
      return ev(`git push ${r.code === 0 ? '成功' : '失败'}`, { exitCode: r.code, outputTail: r.out, command: 'git push', ...(r.code === 0 ? { published: true } : {}) })
    }
    // 远程-only 项目：没有本地 git 工作树；GitHub 源项目本身已在 GitHub 上
    if (remoteSourceKind(project) === 'github' || githubRepoFor(project, root)) {
      const repo = githubRepoFor(project, root)
      return ev(`远程源码即 GitHub 仓库 ${repo ? repo.owner + '/' + repo.repo : ''}（无本地提交可推送，视为已在 GitHub）`, { exitCode: 0, skipped: true, published: true })
    }
    return ev('远程-only 项目没有本地 git 工作树，github-push 不适用', { exitCode: 0, skipped: true })
  }
  if (action === 'github-release') {
    if (!remote) {
      const r = runCmd('gh', ['release', 'create', `v${run.version}`, '--title', `v${run.version}`, '--notes', `Release ${run.version}`, '--repo', project.remote || ''], root)
      return ev(`github-release ${r.code === 0 ? '成功' : '失败'}`, { exitCode: r.code, outputTail: r.out, command: 'gh release create', ...(r.code === 0 ? { published: true } : {}) })
    }
    return githubRelease({ run, root, io, fetchImpl, token: resolveGhToken(io), project })
  }
  if (action === 'market-pr') {
    return marketPr({ project, run, root, io, fetchImpl, token: resolveGhToken(io) })
  }
  // 其它动作（itch/docker/web）：需要对应平台凭据，当前保持 dry-run 替代
  return ev(`${meta.label}：真实执行待凭据接入（当前 dry-run 替代）`, { exitCode: 0, dryRun: true })
}
