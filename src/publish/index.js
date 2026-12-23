// M3 · auto-publish 对外发布执行链（07）。默认 dry-run（安全）；真实执行需显式 enable + 凭据。
// 远程-only 项目（GitHub / npm 源快照）同样可以执行真实发布与市场 PR：快照目录即发布工作区。
// 每动作返回 Evidence；结果可驱动 listing 迁移（pipeline._maybeComplete 读取 published/submitted 标记）。
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRemote, remoteSourceKind, githubRepoFor, parseGitHubRepo } from '../remote.js'
import { extractAiCardSection, extractReadmeFeatures, extractReadmeUsage, buildAiCardSection, insertAiCardIntoReadme } from '../ai-card.js'

const now = () => new Date().toISOString()
const ev = (summary, extra = {}) => ({ kind: 'command', summary, at: now(), ...extra })
const sleep = ms => new Promise(r => setTimeout(r, ms))

export function defaultRunCmd(cmd, args, cwd) {
  try {
    // Windows 下 npm 是 npm.cmd，shell:false 会 ENOENT（spawnSync npm 失败）
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 300000, shell: process.platform === 'win32' })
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
  'github-push': { channelCategory: 'source-repo', label: 'GitHub 推送' },
  'github-release': { channelCategory: 'source-repo', label: 'GitHub Release' },
  'market-pr': { channelCategory: 'plugin-market', label: '市场 PR 提交/更新' },
  'itch-butler': { channelCategory: 'game-store', label: 'itch butler 上传' },
  'docker-push': { channelCategory: 'container-registry', label: 'Docker 推送' },
  'web-deploy': { channelCategory: 'web-deploy', label: 'Web 部署' },
  'release-notes': { label: '版本更新说明' },
  'ai-card': { label: 'AI 卡片（功能说明，自动生成/更新）' },
}

// 发布前自动确保 README（项目介绍）里有当前版本的 AI 卡片（功能清单 + 如何使用）：
// AI 负责生成/更新；用户只需在版本管理里查看和检查。缺失或未含当前版本时自动写入并提交（本地 git / GitHub API）。
async function ensureAiCard({ project, run, root, fetchImpl, token, runCmd, remote }) {
  const version = run.version
  const rdPath = join(root, 'README.md')
  let readme = ''
  try { readme = readFileSync(rdPath, 'utf8') } catch {}
  const sec = extractAiCardSection(readme)
  if (sec && sec.body.includes(version) && sec.body.length >= 150 && /(功能|Features?)/i.test(sec.body) && /(使用|用法|Usage|How to use)/i.test(sec.body)) {
    return ev(`ai-card：AI 卡片已就绪（README 中 ${sec.body.length} 字符，含 v${version} 功能与用法）`, { exitCode: 0, skipped: true, command: 'README.md' })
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
  return ev(`ai-card：已自动${sec ? '更新' : '写入'} AI 卡片（v${version}，${features.length || 1} 项功能 + 使用说明）；${pushed}`, { exitCode: 0, command: 'README.md', updated: true })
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
  if (action === 'market-pr') {
    return marketPr({ project, run, root, io, fetchImpl, token: resolveGhToken(io) })
  }
  if (action === 'release-notes') {
    return ensureReleaseNotes({ project, run, root, io, fetchImpl, token: resolveGhToken(io), runCmd, remote })
  }
  if (action === 'ai-card') {
    return ensureAiCard({ project, run, root, fetchImpl, token: resolveGhToken(io), runCmd, remote })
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
