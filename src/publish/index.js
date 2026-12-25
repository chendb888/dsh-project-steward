// M3 · auto-publish 对外发布执行链（07）。默认 dry-run（安全）；真实执行需显式 enable + 凭据。
// 远程-only 项目（GitHub / npm 源快照）同样可以执行真实发布与市场 PR：快照目录即发布工作区。
// 每动作返回 Evidence；结果可驱动 listing 迁移（pipeline._maybeComplete 读取 published/submitted 标记）。
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, appendFileSync, copyFileSync, renameSync, readdirSync, rmSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isRemote, remoteSourceKind, githubRepoFor, parseGitHubRepo } from '../remote.js'
import { extractAiCardSection, extractReadmeFeatures, extractReadmeUsage, buildAiCardSection, insertAiCardIntoReadme, buildAiIntroCard } from '../ai-card.js'

const now = () => new Date().toISOString()
const ev = (summary, extra = {}) => ({ kind: 'command', summary, at: now(), ...extra })
const sleep = ms => new Promise(r => setTimeout(r, ms))

export function defaultRunCmd(cmd, args, cwd) {
  try {
    // Windows 下 npm 是 npm.cmd，shell:false 会 ENOENT（spawnSync npm 失败）
    // shell:true 时参数按空格拼接：含空格/特殊字符的参数必须加引号，否则被拆散
    const safeArgs = process.platform === 'win32'
      ? args.map(a => /[\s"&|<>^()]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : a)
      : args
    const r = spawnSync(cmd, safeArgs, { cwd, encoding: 'utf8', timeout: 300000, shell: process.platform === 'win32' })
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
import { extractVersionSection } from '../changelog.js'

// 魔搭（ModelScope）国内镜像仓库：每个项目一个数据集仓库（默认 <owner>/<项目仓库名>，如 chendb/dsh-project-board）。
// 版本来源始终是 GitHub 发布的版本（npm 包 = 该 tag 的发布产物）；魔搭只作为国内镜像，
// 每次发布把当前版本 tgz + README + LICENSE 推到魔搭数据集仓库，并保持「仅保留当前版本 tgz」。
export const MODELSCOPE_DEFAULT_REPO = 'chendb/dsh-project-steward'
export const MODELSCOPE_DEFAULT_URL = 'https://www.modelscope.cn/datasets/chendb/dsh-project-steward.git'
const MODELSCOPE_OWNER = 'chendb'
// 解析该项目对应的魔搭仓库 owner/repo：
//   1) project.modelscopeRepo（项目级配置，如 chendb/dsh-project-board）
//   2) 环境变量 STEWARD_MODELSCOPE_REPOS="pkgA=owner/repoA,pkgB=owner/repoB"（按 npm 包名映射）
//   3) io.modelscopeRepo / 环境变量 STEWARD_MODELSCOPE_REPO（全局覆盖，向后兼容）
//   4) 由 GitHub 仓库名或 npm 包名末段推导 <owner>/<name>（魔搭仓库与源码同名）
//   5) 兜底 MODELSCOPE_DEFAULT_REPO
export function modelscopeRepoFor(project, root, io) {
  if (project?.modelscopeRepo) return String(project.modelscopeRepo).trim()
  const envMap = process.env.STEWARD_MODELSCOPE_REPOS
  if (envMap && project) {
    const pkgName = project.pkgName || project.npmPackage || ''
    const gh = githubRepoFor(project, root)
    const short = pkgName ? pkgName.split('/').pop() : (gh ? gh.repo : '')
    for (const pair of String(envMap).split(/[,;]\s*/)) {
      const eq = pair.indexOf('=')
      if (eq < 0) continue
      const k = pair.slice(0, eq).trim(), v = pair.slice(eq + 1).trim()
      if (k && v && (k === short || k === pkgName)) return v
    }
  }
  if (io?.modelscopeRepo) return io.modelscopeRepo
  const env = process.env.STEWARD_MODELSCOPE_REPO
  if (env) return env
  if (project) {
    const gh = githubRepoFor(project, root)
    if (gh?.repo) return `${MODELSCOPE_OWNER}/${gh.repo}`
    const pkgName = project.pkgName || project.npmPackage || ''
    if (pkgName) return `${MODELSCOPE_OWNER}/${String(pkgName).split('/').pop()}`
    try { const pj = readPkg(root); if (pj?.name) return `${MODELSCOPE_OWNER}/${String(pj.name).split('/').pop()}` } catch {}
    if (project.name) {
      const slug = String(project.name).split('·')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      if (slug) return `${MODELSCOPE_OWNER}/${slug}`
    }
  }
  return MODELSCOPE_DEFAULT_REPO
}

// 读取魔搭访问令牌：优先 io.modelscopeToken，其次环境变量 STEWARD_MODELSCOPE_TOKEN，
// 再其次本地 token 文件（STEWARD_MODELSCOPE_TOKEN_FILE）。令牌不进日志/台账/git。
export function resolveModelscopeToken(io) {
  if (io && Object.prototype.hasOwnProperty.call(io, 'modelscopeToken')) return io.modelscopeToken || null
  const env = process.env.STEWARD_MODELSCOPE_TOKEN
  if (env) return env.trim()
  const file = process.env.STEWARD_MODELSCOPE_TOKEN_FILE
  if (file) {
    try { const t = readFileSync(file, 'utf8').trim(); if (t) return t } catch { /* 无文件 */ }
  }
  return null
}

const redactToken = (s, token) => {
  let out = String(s || '')
  if (token) out = out.split(token).join('***')
  return out
}

// 魔搭同步：dry-run 安全；真实执行需要魔搭令牌。返回 Evidence（published:true → 自动上架 listing）。
async function modelscopeSync({ project, run, root, io, runCmd, repo }) {
  const version = String(run.version || '')
  const pkg = readPkg(root)
  if (!pkg?.name || !version) return ev('modelscope-sync：缺少 package.json name 或发布版本', { exitCode: 1 })
  const token = resolveModelscopeToken(io)
  if (!token) return ev('modelscope-sync：缺少魔搭访问令牌（设置 STEWARD_MODELSCOPE_TOKEN 或 STEWARD_MODELSCOPE_TOKEN_FILE）', { exitCode: 1 })
  const scopeRepo = repo || MODELSCOPE_DEFAULT_REPO
  const tgzName = `${pkg.name.replace(/^@/, '').replace(/\//g, '-')}-${version}.tgz`
  const npmTgz = `https://registry.npmjs.org/${pkg.name.replace('/', '%2f')}/-/${tgzName}`
  const url = `https://www.modelscope.cn/datasets/${scopeRepo}.git`
  // 若该项目的魔搭仓库尚未创建（公开 OpenAPI 详情 404），先用令牌创建同名公开数据集仓库（幂等：已存在则跳过）。
  // 注意：探测必须成功拿到 OpenAPI JSON 响应（含 success/data 结构）才算「确认不存在」；网络错误或非 OpenAPI 响应不触发建仓。
  try {
    const fetchImpl = io?.fetch || globalThis.fetch
    const probe = await fetchImpl(`https://modelscope.cn/openapi/v1/datasets/${scopeRepo}`)
    let probeJson = null
    if (probe && probe.ok !== false && typeof probe.json === 'function') { try { probeJson = await probe.json() } catch {} }
    const confirmedMissing = probe && probe.ok === false && probe.status === 404 && probeJson && (probeJson.success === false || probeJson.Code === 404 || probeJson.code === 'NOT_FOUND')
    if (confirmedMissing) {
      const [owner, repoName] = String(scopeRepo).split('/')
      const created = await fetchImpl('https://modelscope.cn/openapi/v1/datasets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ owner, repo_name: repoName, display_name: repoName, license: 'mit', visibility: 'public', description: pkg.description || '' }),
      })
      if (created && created.ok === false) {
        return ev(`modelscope-sync：魔搭仓库 ${scopeRepo} 不存在且创建失败 HTTP ${created.status}`, { exitCode: 1 })
      }
    }
  } catch { /* 探测失败不阻断：仍按原流程尝试克隆 */ }
  const work = join(root, `.steward-modelscope-${process.pid}-${Date.now()}`)
  const out = []
  const run2 = (cmd, args, cwd) => {
    const r = runCmd(cmd, args, cwd)
    out.push(redactToken(r.out || '', token))
    return r
  }
  try {
    // 临时目录需先创建：npm pack / curl -o 不会自动建父目录
    mkdirSync(work, { recursive: true })
    // 1) 取当前版本 tgz：优先本地打包（与 npm publish 产物一致）
    let haveTgz = false
    const localPack = run2('npm', ['pack', '--pack-destination', work], root)
    if (localPack.code === 0 && existsSync(join(work, tgzName))) haveTgz = true
    if (!haveTgz) {
      const dl = run2('curl', ['-fsSL', npmTgz, '-o', join(work, tgzName)], root)
      if (dl.code === 0 && existsSync(join(work, tgzName))) haveTgz = true
    }
    if (!haveTgz) return ev(`modelscope-sync：无法取得 ${tgzName}（本地打包与 npm 下载均失败）`, { exitCode: 1, outputTail: redactToken(out.join('\n').slice(-1500), token) })
    // 2) 匿名克隆魔搭仓库（用干净 URL，令牌只用于 push）
    const repoDir = join(work, 'repo')
    const clone = run2('git', ['clone', '--depth', '1', url, repoDir], root)
    if (clone.code !== 0 || !existsSync(join(repoDir, '.git'))) return ev(`modelscope-sync：克隆魔搭仓库 ${scopeRepo} 失败`, { exitCode: 1, outputTail: redactToken(out.join('\n').slice(-1500), token) })
    // 3) 魔搭默认 .gitattributes 会把 *.tgz 路由到 Git LFS → 普通 clone 只得指针；
    //    小文件（≤10 MiB）为当前 tgz 追加排除规则（放在文件末尾，最后匹配生效），让普通 clone 直接拿到包。
    //    大文件（>10 MiB）魔搭拒绝非 LFS 文件 → 保留默认 LFS 规则，并用 git lfs 管（git lfs install --local）。
    // 魔搭 pre-receive 限制：非 LFS 单文件 > 10 MiB 会被拒（"contains non-LFS files larger than 10 MiB"）
    const MS_NON_LFS_LIMIT = 10 * 1024 * 1024
    let tgzBytes = 0
    try { tgzBytes = statSync(join(work, tgzName)).size } catch {}
    const useLfs = tgzBytes > MS_NON_LFS_LIMIT
    if (useLfs) {
      // 配置仓库级 lfs 过滤器（git lfs 已安装时）；让 *.tgz 按仓库 .gitattributes 走 LFS
      const lfsInst = run2('git', ['lfs', 'install', '--local'], repoDir)
      if (lfsInst.code !== 0) return ev(`modelscope-sync：${tgzName} 超过 10 MiB 需走 Git LFS，但本机 git lfs 不可用（git lfs install 失败）`, { exitCode: 1, outputTail: redactToken(out.join('\n').slice(-1200), token) })
    } else {
      try {
        const ga = readFileSync(join(repoDir, '.gitattributes'), 'utf8')
        if (!ga.includes(`${tgzName} -filter`)) appendFileSync(join(repoDir, '.gitattributes'), `\n${tgzName} -filter -diff -merge -text\n`)
      } catch { /* 无 .gitattributes 时由 git 默认策略处理 */ }
    }
    // 把当前版本 tgz 放进克隆仓库（work 是临时工作目录，repoDir 是克隆出的魔搭仓库）
    copyFileSync(join(work, tgzName), join(repoDir, tgzName))
    // 4) 放 README + LICENSE（本地仓库有则带上；README 的版本号随发布更新）
    const readme = join(root, 'README.md')
    if (existsSync(readme)) copyFileSync(readme, join(repoDir, 'README.md'))
    for (const lic of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) if (existsSync(join(root, lic))) { copyFileSync(join(root, lic), join(repoDir, lic)); break }
    // 5) 仅保留当前版本 tgz（避免旧包堆积）
    for (const f of readdirSync(repoDir)) {
      if (f.endsWith('.tgz') && f !== tgzName) rmSync(join(repoDir, f), { force: true })
    }
    run2('git', ['config', 'user.name', 'dsh-project-steward'], repoDir)
    run2('git', ['config', 'user.email', 'steward@localhost'], repoDir)
    run2('git', ['add', '-A'], repoDir)
    // 没有任何变更 → 视为已同步（幂等）
    const st = run2('git', ['status', '--porcelain'], repoDir)
    if (!String(st.out || '').trim()) {
      return ev(`modelscope-sync：魔搭仓库 ${scopeRepo} 已是 ${pkg.name}@${version}，无需推送`, { exitCode: 0, skipped: true, published: true, command: `https://modelscope.cn/datasets/${scopeRepo}` })
    }
    const commit = run2('git', ['commit', '-m', `同步 ${pkg.name}@${version} 到魔搭（tgz + README/LICENSE）`], repoDir)
    if (commit.code !== 0) return ev('modelscope-sync：提交魔搭仓库失败', { exitCode: 1, outputTail: redactToken(out.join('\n').slice(-1500), token) })
    // 6) 推送：令牌只出现在进程参数中且输出全部脱敏；origin 保持无令牌 URL
    const push = run2('git', ['push', `https://oauth2:${token}@www.modelscope.cn/datasets/${scopeRepo}.git`, 'HEAD:master'], repoDir)
    if (push.code !== 0) return ev(`modelscope-sync：推送魔搭仓库 ${scopeRepo} 失败`, { exitCode: 1, outputTail: redactToken(out.join('\n').slice(-1500), token) })
    return ev(`modelscope-sync：已同步 ${pkg.name}@${version} 到魔搭 ${scopeRepo}${useLfs ? '（大文件走 Git LFS）' : ''}`, {
      exitCode: 0, published: true, command: `https://modelscope.cn/datasets/${scopeRepo}`,
      tgz: tgzName, outputTail: redactToken(out.join('\n').slice(-800), token),
    })
  } catch (e) {
    return ev(`modelscope-sync：${redactToken(String(e.message || e), token)}`, { exitCode: 1 })
  } finally {
    try { rmSync(work, { recursive: true, force: true }) } catch { /* 清理失败不影响结果 */ }
  }
}

async function githubRelease({ run, root, io, fetchImpl, token, project }) {
  const repo = githubRepoFor(project, root)
  if (!repo) return ev('github-release：无法确定 GitHub 仓库', { exitCode: 1 })
  if (!token) return ev('github-release：缺少 GitHub 凭据（请 gh auth login 或设置 GITHUB_TOKEN）', { exitCode: 1 })
  const tag = `v${run.version}`
  const exists = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases/tags/${encodeURIComponent(tag)}`)
  if (exists.ok) return ev(`github-release：Release ${tag} 已存在，跳过创建`, { exitCode: 0, skipped: true, published: true, command: `https://github.com/${repo.owner}/${repo.repo}/releases/tag/${tag}` })
  let notes = (run && run.changelog && String(run.changelog).trim()) || `Release ${run.version}`
  try {
    const sec = extractVersionSection(root, run.version)
    if (sec) notes = sec.slice(0, 4000)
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
  'modelscope-sync': { channelCategory: 'model-community', label: '魔搭同步（国内镜像仓库）' },
  'github-push': { channelCategory: 'source-repo', label: 'GitHub 推送' },
  'github-release': { channelCategory: 'source-repo', label: 'GitHub Release' },
  'market-pr': { channelCategory: 'plugin-market', label: '市场 PR 提交/更新' },
  'itch-butler': { channelCategory: 'game-store', label: 'itch butler 上传' },
  'docker-push': { channelCategory: 'container-registry', label: 'Docker 推送' },
  'web-deploy': { channelCategory: 'web-deploy', label: 'Web 部署' },
  'release-notes': { label: '版本更新说明' },
  'ai-card': { label: 'AI 卡片（功能说明，自动生成/更新）' },
  'project-intro': { label: '项目介绍（AI 介绍卡 → 各仓库/市场介绍）' },
}

// 发布前自动确保 README（项目介绍）里有当前版本的 AI 卡片（功能清单 + 如何使用）：
// AI 负责生成/更新；用户只需在版本管理里查看和检查。缺失或未含当前版本时自动写入并提交（本地 git / GitHub API）。
// 每次发布都把「AI 介绍卡」摘要写进 GitHub 仓库介绍（About description，≤350 字符）并补 ai-card topic，
// 让 GitHub / 市场上能搜到这个 AI 阅读卡。
async function syncGithubAiIntro({ project, root, fetchImpl, token, version, cardBody }) {
  const repo = githubRepoFor(project, root)
  if (!repo) return { ok: true, skipped: true, summary: 'GitHub 仓库未识别，未更新仓库介绍' }
  if (!token) return { ok: false, skipped: true, summary: '无 GitHub 凭据，未更新 GitHub 仓库介绍' }
  try {
    const cur = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}`)
    if (!cur.ok) return { ok: false, summary: `GitHub 仓库介绍读取失败 HTTP ${cur.status}` }
    const intro = buildAiIntroCard({ name: project.name, version, cardBody })
    const old = String(cur.json?.description || '')
    const topics = Array.isArray(cur.json?.topics) ? cur.json.topics : []
    const wantTopics = topics.includes('ai-card') ? topics : [...topics, 'ai-card'].slice(0, 20)
    if (old.trim() === intro.trim() && wantTopics.length === topics.length) return { ok: true, skipped: true, summary: 'GitHub 仓库介绍已含 AI 卡片摘要（最新）' }
    const patch = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}`, { method: 'PATCH', body: { description: intro, topics: wantTopics } })
    if (!patch.ok) return { ok: false, summary: `GitHub 仓库介绍更新失败 HTTP ${patch.status}` }
    return { ok: true, summary: 'GitHub 仓库介绍已更新为 AI 卡片摘要' }
  } catch (e) { return { ok: false, summary: 'GitHub 仓库介绍更新失败：' + String(e.message || e) } }
}

async function ensureAiCard({ project, run, root, fetchImpl, token, runCmd, remote }) {
  const version = run.version
  const rdPath = join(root, 'README.md')
  let readme = ''
  try { readme = readFileSync(rdPath, 'utf8') } catch {}
  const sec = extractAiCardSection(readme)
  if (sec && sec.body.includes(version) && sec.body.length >= 150 && /(功能|Features?)/i.test(sec.body) && /(使用|用法|Usage|How to use)/i.test(sec.body)) {
    // 每次一键上架都更新 GitHub 仓库介绍（AI 介绍卡摘要），即便 README 卡片已是最新
    const intro = await syncGithubAiIntro({ project, root, fetchImpl, token, version, cardBody: sec.body })
    return ev(`ai-card：AI 卡片已就绪（README 中 ${sec.body.length} 字符，含 v${version} 功能与用法）；${intro.summary}`, { exitCode: 0, skipped: true, command: 'README.md' })
  }
  let pkg = {}
  try { pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) } catch {}
  const desc = pkg.description || project.notes || project.name
  const features = extractReadmeFeatures(readme).slice(0, 12)
  const usage = extractReadmeUsage(readme)
  const repoUrl = project.remote || (pkg.repository && typeof pkg.repository === 'string' ? pkg.repository.replace(/^git\+/, '').replace(/\.git$/, '') : '')
  const card = buildAiCardSection({
    name: project.name, repoUrl, desc, version,
    features: features.length ? features : [desc],
    usage: usage.length ? usage : ['按 README 的说明安装项目，再按说明完成输入与操作。'],
  })
  let next = insertAiCardIntoReadme(readme, card)
  if (!readme.trim()) next = `# ${project.name}\n\n${desc ? desc + '\n\n' : ''}${card.trimEnd()}\n`
  if (!next || next === readme) return ev('ai-card：无法更新 README 的 AI 卡片', { exitCode: 1, command: 'README.md' })
  let pushed = ''
  if (!remote) {
    writeFileSync(rdPath, next, 'utf8')
    try {
      runCmd('git', ['-C', root, 'add', 'README.md'], root)
      const r = runCmd('git', ['-c', 'user.name=dsh-project-steward', '-c', 'user.email=steward@localhost', '-C', root, 'commit', '-m', `docs: AI 卡片自动更新到 v${version}`], root)
      pushed = `本机已提交（${r.code === 0 ? '成功' : '失败'}），由 github-push 步骤推送`
    } catch { pushed = '本机提交失败' }
  } else {
    const repo = githubRepoFor(project, root)
    if (repo && token) {
      try {
        const cur = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/contents/README.md`)
        const body = { message: `docs: AI 卡片自动更新到 v${version}`, content: Buffer.from(next, 'utf8').toString('base64') }
        if (cur.ok && cur.json?.sha) body.sha = cur.json.sha
        const put = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/contents/README.md`, { method: 'PUT', body })
        if (!put.ok) throw new Error(`PUT README.md HTTP ${put.status}`)
        pushed = 'GitHub 已提交'
      } catch (e) { pushed = 'GitHub 提交失败：' + String(e.message || e) }
    } else pushed = '无 GitHub 凭据，仅写入发布快照'
  }
  const intro = await syncGithubAiIntro({ project, root, fetchImpl, token, version, cardBody: card })
  return ev(`ai-card：已自动${sec ? '更新' : '写入'} AI 卡片（v${version}，${features.length || 1} 项功能 + 使用说明）；${pushed}；${intro.summary}`, { exitCode: 0, command: 'README.md', updated: true })
}

// 魔搭（ModelScope）数据集「简介」字段：写成 AI 介绍卡摘要（含 AI 卡片 / 功能清单 / 如何使用 / 当前版本）
async function syncModelscopeIntro({ project, root, io, fetchImpl, intro }) {
  const token = resolveModelscopeToken(io)
  if (!token) return { ok: true, skipped: true, summary: '无魔搭令牌，跳过魔搭数据集简介' }
  const repo = modelscopeRepoFor(project, root, io)
  try {
    const cur = await fetchImpl(`https://modelscope.cn/openapi/v1/datasets/${repo}`)
    if (cur && cur.ok === false) {
      if (cur.status === 404) return { ok: true, skipped: true, summary: `魔搭仓库 ${repo} 尚未创建，跳过简介同步` }
      return { ok: false, summary: `魔搭数据集简介读取失败 HTTP ${cur.status}` }
    }
    const curJson = typeof cur.json === 'function' ? await cur.json() : null
    const old = String(curJson?.data?.description || '')
    // 保留 UNLICENSED 许可提醒（应用图纸库）
    let next = intro
    if (old.includes('UNLICENSED') && !intro.includes('UNLICENSED')) next = `${intro} 许可：UNLICENSED（公开可克隆不等同于商业再分发授权，详见 README）。`
    if (old.trim() === next.trim()) return { ok: true, skipped: true, summary: `魔搭数据集简介已含 AI 卡片（${repo}）` }
    const patch = await fetchImpl(`https://modelscope.cn/openapi/v1/datasets/${repo}/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ description: next }),
    })
    if (patch && patch.ok === false) return { ok: false, summary: `魔搭数据集简介更新失败 HTTP ${patch.status}` }
    return { ok: true, summary: `魔搭数据集简介已更新为 AI 卡片摘要（${repo}）` }
  } catch (e) { return { ok: false, summary: '魔搭数据集简介同步失败：' + String(e.message || e) } }
}

// 「项目介绍」必需步骤：每次一键上架/更新，都把 AI 介绍卡写进各仓库/市场的介绍字段并核验：
//   - GitHub 仓库 About description（含「AI 卡片（AI Usage Card）」+ ai-card topic）
//   - 魔搭数据集简介（description）
//   - npm / npmmirror 的 README（registry readme 需含 AI 卡片）
//   - 发布前 README 的 AI 卡片必须含当前版本
// 任一失败 → 步骤 failed（blocking，阻断发布）。
async function projectIntroSync({ project, root, io, fetchImpl, token, run }) {
  const version = String(run?.version || '')
  let readme = ''
  try { readme = readFileSync(join(root, 'README.md'), 'utf8') } catch {}
  const sec = extractAiCardSection(readme)
  if (!sec || !sec.body.includes(version) || sec.body.length < 150) {
    return ev(`project-intro：README 缺少含当前版本 v${version} 的 AI 卡片（先完成 ai-card 步骤）`, { exitCode: 1, command: 'README.md' })
  }
  const intro = buildAiIntroCard({ name: project.name, version, cardBody: sec.body })
  const notes = []
  let ok = true
  // 1) GitHub 仓库介绍（About description）
  const gh = await syncGithubAiIntro({ project, root, fetchImpl, token, version, cardBody: sec.body })
  if (!gh.ok) ok = false
  notes.push(gh.summary)
  // 2) 魔搭数据集简介
  const ms = await syncModelscopeIntro({ project, root, io, fetchImpl, intro })
  if (!ms.ok) ok = false
  notes.push(ms.summary)
  // 3) 核验 npm / npmmirror README 里含 AI 卡片
  const pkg = readPkg(root)
  if (pkg?.name) {
    for (const [label, url] of [
      ['npm', `https://registry.npmjs.org/${pkg.name.replace('/', '%2f')}`],
      ['npmmirror', `https://registry.npmmirror.com/${pkg.name.replace('/', '%2f')}`],
    ]) {
      try {
        const r = await fetchImpl(url)
        const j = await r.json()
        const text = String(j?.readme || '')
        const has = text.includes('AI 卡片') || text.includes('AI Usage Card')
        if (!has) { ok = false; notes.push(`${label} README 未见 AI 卡片`) } else notes.push(`${label} README 含 AI 卡片`)
      } catch { ok = false; notes.push(`${label} README 核验失败`) }
    }
  }
  return ev(`project-intro：项目介绍已同步并核验（${notes.join('；')}）`, { exitCode: ok ? 0 : 1, command: 'project-intro' })
}

// 一键部署工作流的第一步：确保当前版本的"版本更新说明"写在 CHANGELOG.md / README.md。
// 已有（CHANGELOG 含该版本小节或 README 含版本号）则跳过，不覆盖手写内容；
// 缺失时自动生成：优先用 CHANGELOG 小节里的条目，否则用 git 提交记录（远程项目用 GitHub commits API），
// 按类别汇总后写入文件；本地 git 仓库自动 commit（后续 github-push 步骤推送），远程 GitHub 项目经 GitHub API 提交。
async function ensureReleaseNotes({ project, run, root, io, fetchImpl, token, runCmd, remote }) {
  const version = run.version
  const date = new Date().toISOString().slice(0, 10)
  const clPath = join(root, 'CHANGELOG.md'), rdPath = join(root, 'README.md')
  let changelog = '', readme = ''
  try { changelog = readFileSync(clPath, 'utf8') } catch {}
  try { readme = readFileSync(rdPath, 'utf8') } catch {}
  const sec = extractVersionSection(root, version)
  const hasCl = !!sec || changelog.includes(version)
  const hasRd = readme.includes(version)
  if (hasCl && hasRd) return ev(`release-notes：版本更新说明已存在（CHANGELOG / README 均含 ${version}）`, { exitCode: 0, skipped: true, command: 'CHANGELOG.md / README.md' })
  let bullets = []
  if (sec) bullets = sec.split(/\r?\n/).map(l => l.trim()).filter(l => /^[-*]\s+/.test(l))
  if (!bullets.length) {
    let commits = []
    if (!remote) {
      try {
        const tagRes = runCmd('git', ['-C', root, 'tag', '--sort=-creatordate'], root)
        const tags = (tagRes.out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        const prevTag = tags.find(t => t !== `v${version}` && t.replace(/^v/, '') !== version)
        const r = runCmd('git', ['-C', root, 'log', ...(prevTag ? [`${prevTag}..HEAD`] : ['-n', '20']), '--pretty=format:%s'], root)
        commits = (r.out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      } catch {}
    } else {
      const repo = githubRepoFor(project, root)
      if (repo && token) {
        try {
          let since = null
          const rels = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases?per_page=20`)
          if (rels.ok && Array.isArray(rels.json)) {
            const prev = rels.json.find(r => r.tag_name && r.tag_name !== `v${version}`)
            if (prev?.published_at) since = prev.published_at
          }
          const cs = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/commits${since ? `?since=${encodeURIComponent(since)}&per_page=30` : '?per_page=20'}`)
          if (cs.ok && Array.isArray(cs.json)) commits = cs.json.map(c => String(c.commit?.message || '').split(/\r?\n/)[0].trim()).filter(Boolean)
        } catch {}
      }
    }
    commits = [...new Set(commits)].filter(s => s && !/^merge\b/i.test(s) && !/^release:/i.test(s))
    const clean = s => s.replace(/^(feat|fix|docs|chore|refactor|test|perf|style)(\([^)]*\))?:\s*/i, '').trim()
    const added = commits.filter(s => /^(feat|add|new)/i.test(s) || /新增|添加|支持/.test(s)).map(clean)
    const fixed = commits.filter(s => /^(fix|bug)/i.test(s) || /修复|修正/.test(s)).map(clean)
    const rest = commits.filter(s => !added.includes(clean(s)) && !fixed.includes(clean(s))).map(clean)
    bullets = [...new Set([...added, ...fixed, ...rest])].filter(Boolean).slice(0, 20).map(s => '- ' + s)
  }
  if (!bullets.length) {
    return ev(`release-notes：缺少 ${version} 的版本更新说明，且未找到可汇总的 Git/GitHub 提交记录；请先在 CHANGELOG.md / README.md 写好本版本说明（或在版本管理里点「✏️ 编辑说明」）再发布`, { exitCode: 1, command: 'CHANGELOG.md / README.md' })
  }
  const body = bullets.join('\n')
  const noteForReadme = `### ${version}（${date}）\n\n${body}\n`
  if (!hasCl) {
    const md = `## [${version}] - ${date}\n\n${body}\n`
    if (changelog.trim()) {
      const lines = changelog.split(/\r?\n/)
      let idx = lines.findIndex(l => /^##\s/.test(l.trim()))
      if (idx < 0) idx = lines.length
      const before = lines.slice(0, idx).join('\n').replace(/\s+$/, '')
      const after = lines.slice(idx).join('\n').replace(/^\n+/, '')
      changelog = (before ? before + '\n\n' : '') + md + (after ? '\n' + after : '') + '\n'
    } else changelog = `# Changelog\n\n${md}`
    writeFileSync(clPath, changelog, 'utf8')
  }
  if (!hasRd) {
    if (!readme.trim()) readme = `# ${project.name}\n\n${project.notes ? '> ' + project.notes + '\n\n' : ''}## 版本更新说明\n\n${noteForReadme}`
    else if (/##\s*版本更新说明/.test(readme)) readme = readme.replace(/(##\s*版本更新说明\s*\r?\n)/, `$1\n${noteForReadme}\n`)
    else readme = (readme.trimEnd() + '\n\n## 版本更新说明\n\n' + noteForReadme).trimEnd() + '\n'
    writeFileSync(rdPath, readme, 'utf8')
  }
  let pushed = ''
  if (!remote) {
    try {
      runCmd('git', ['-C', root, 'add', 'CHANGELOG.md', 'README.md'], root)
      const r = runCmd('git', ['-c', 'user.name=dsh-project-steward', '-c', 'user.email=steward@localhost', '-C', root, 'commit', '-m', `docs: ${version} 版本更新说明`], root)
      pushed = `本机已提交（${r.code === 0 ? '成功' : '失败'}），由 github-push 步骤推送`
    } catch { pushed = '本机提交失败' }
  } else {
    const repo = githubRepoFor(project, root)
    if (repo && token) {
      try {
        const pushFile = async (rel, content) => {
          const cur = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/contents/${rel}`)
          const body = { message: `docs: ${version} 版本更新说明`, content: Buffer.from(content, 'utf8').toString('base64') }
          if (cur.ok && cur.json?.sha) body.sha = cur.json.sha
          const put = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/contents/${rel}`, { method: 'PUT', body })
          if (!put.ok) throw new Error(`PUT ${rel} HTTP ${put.status}`)
        }
        if (!hasCl) await pushFile('CHANGELOG.md', changelog)
        if (!hasRd) await pushFile('README.md', readme)
        pushed = 'GitHub 已提交'
      } catch (e) { pushed = 'GitHub 提交失败：' + String(e.message || e) }
    } else pushed = '无 GitHub 凭据，仅写入发布快照'
  }
  return ev(`release-notes：已生成 ${version} 版本更新说明（${bullets.length} 条）；${pushed}`, { exitCode: 0, command: 'CHANGELOG.md / README.md' })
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
    return githubRelease({ run, root, io, fetchImpl, token: resolveGhToken(io), project })
  }
  if (action === 'modelscope-sync') {
    return modelscopeSync({ project, run, root, io, runCmd, repo: modelscopeRepoFor(project, root, io) })
  }
  if (action === 'market-pr') {
    return marketPr({ project, run, root, io, fetchImpl, token: resolveGhToken(io) })
  }
  if (action === 'release-notes') {
    return ensureReleaseNotes({ project, run, root, io, fetchImpl, token: resolveGhToken(io), runCmd, remote })
  }
  if (action === 'ai-card') {
    return ensureAiCard({ project, run, root, fetchImpl, token: resolveGhToken(io), runCmd, remote })
  }
  if (action === 'project-intro') {
    return projectIntroSync({ project, root, run, io, fetchImpl, token: resolveGhToken(io) })
  }
  // 其它动作（itch/docker/web）：需要对应平台凭据，当前保持 dry-run 替代
  return ev(`${meta.label}：真实执行待凭据接入（当前 dry-run 替代）`, { exitCode: 0, dryRun: true })
}

// 版本回滚：把各渠道的"最新版本"指针切回指定版本（不改写 npm 历史版本、不删代码）。
//  npm: dist-tag latest → pkg@version；npmmirror: 校验其 latest 跟随；GitHub: 把 v<version> Release 标为 Latest；
//  DSH 市场：跟随 npm latest（官方探测后生效）。
export async function rollbackToVersion({ project, pkgName, version, dryRun = false, io = {} } = {}) {
  const runCmd = io.runCmd || defaultRunCmd
  const fetchImpl = io.fetch || globalThis.fetch
  const token = resolveGhToken(io)
  const repo = githubRepoFor(project, project.rootPath)
  const results = []
  if (pkgName) {
    if (dryRun) {
      results.push({ channel: 'npm', ok: true, dryRun: true, summary: `[dry-run] npm dist-tag add ${pkgName}@${version} latest` })
    } else {
      const r = runCmd('npm', ['dist-tag', 'add', `${pkgName}@${version}`, 'latest'], io.cwd || process.cwd())
      results.push({ channel: 'npm', ok: r.code === 0, summary: r.code === 0 ? `npm latest 已指向 ${pkgName}@${version}` : `npm dist-tag 失败：${String(r.out || '').slice(0, 300)}`, out: r.out })
    }
  }
  if (pkgName) {
    if (dryRun) {
      results.push({ channel: 'npmmirror', ok: true, dryRun: true, summary: `[dry-run] 校验 npmmirror latest 指向 ${version}` })
    } else {
      let latest = null
      for (let i = 0; i < 4; i++) {
        try {
          const r = await fetchImpl(`https://registry.npmmirror.com/${pkgName.replace('/', '%2f')}`)
          const j = await r.json()
          latest = j?.['dist-tags']?.latest || null
          if (latest === version) break
        } catch {}
        if (i < 3) await sleep(4000)
      }
      results.push({ channel: 'npmmirror', ok: latest === version, summary: latest === version ? `npmmirror latest 已同步为 ${version}` : `npmmirror latest 尚为 ${latest || '未知'}（镜像同步可能延迟，稍后自动跟上）` })
    }
  }
  if (repo) {
    if (dryRun) {
      results.push({ channel: 'github', ok: true, dryRun: true, summary: `[dry-run] GitHub Release v${version} 标记为 Latest` })
    } else if (!token) {
      results.push({ channel: 'github', ok: false, summary: '缺少 GitHub 凭据（gh auth login 或 GITHUB_TOKEN）' })
    } else {
      try {
        const rel = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases/tags/${encodeURIComponent('v' + version)}`)
        if (rel.ok && rel.json?.id) {
          const patch = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases/${rel.json.id}`, { method: 'PATCH', body: { make_latest: 'true' } })
          results.push({ channel: 'github', ok: patch.ok, summary: patch.ok ? `GitHub Release v${version} 已标记为 Latest` : `GitHub Release Latest 标记失败 HTTP ${patch.status}` })
        } else {
          // 该版本没有 GitHub Release：尝试用 tag 现建一个并直接设为 Latest
          let body = `Rollback to v${version}`
          try { const sec = extractVersionSection(project.rootPath, version); if (sec) body = sec.slice(0, 4000) } catch {}
          const created = await ghApi(fetchImpl, token, `/repos/${repo.owner}/${repo.repo}/releases`, { method: 'POST', body: { tag_name: `v${version}`, name: `v${version}`, body, make_latest: 'true' } })
          results.push({ channel: 'github', ok: created.ok, summary: created.ok ? `已为 v${version} 创建 GitHub Release 并设为 Latest` : `GitHub Release 不存在且创建失败 HTTP ${created.status}` })
        }
      } catch (e) { results.push({ channel: 'github', ok: false, summary: 'GitHub Release 操作失败：' + String(e.message || e) }) }
    }
  }
  results.push({ channel: 'DSH市场', ok: true, pending: true, summary: 'DSH 官方市场跟随 npm latest（官方探测后显示回滚后的版本）' })
  return { version, ok: results.filter(x => !x.pending).every(x => x.ok), results }
}
