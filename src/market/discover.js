// M14 · 竞品发现适配器（03§6b / 07）。可注入 fetch 测试不联网。竞品文本为不可信数据。
const defaultFetch = (...a) => globalThis.fetch(...a)
const now = () => new Date().toISOString()

// 自身身份：项目名 / npm 包名（notes）/ GitHub 仓库 owner+repo / 账号。
// 用于排除自己，以及自己账号下的其他项目（不能把自己当竞品）。
function selfIdentity(project, extraNames = []) {
  const names = new Set(), owners = new Set(), urls = new Set()
  const addName = n => { if (n) names.add(String(n).toLowerCase()) }
  addName(project.name)
  for (const n of extraNames) addName(n)
  for (const raw of [project.remote, project.rootPath]) {
    const gh = String(raw || '').match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i)
    if (gh) {
      addName(gh[2]); addName(`${gh[1]}/${gh[2]}`); owners.add(gh[1].toLowerCase())
      urls.add(`https://github.com/${gh[1]}/${gh[2]}`.toLowerCase())
    }
  }
  const notes = `${project.notes || ''} ${project.name || ''} ${project.remote || ''}`
  const m = notes.match(/(?:npm\s*包名|npm\s*package|包名|package)\s*[:：]?\s*([@a-z0-9][\w./-]*)/i) || notes.match(/(@[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*)/i)
  if (m) {
    addName(m[1])
    if (m[1].startsWith('@')) owners.add(m[1].slice(1).split('/')[0].toLowerCase())
  }
  return (name, url, owner) => {
    const nl = String(name || '').toLowerCase(), ul = String(url || '').toLowerCase()
    if (!nl && !ul) return false
    if (names.has(nl) || (ul && urls.has(ul))) return true
    for (const o of owners) {
      if (owner && String(owner).toLowerCase() === o) return true
      if (nl === o || nl.startsWith('@' + o + '/') || nl.startsWith(o + '/')) return true
      if (ul && ul.includes(`/${o}/`)) return true
    }
    return false
  }
}

export async function discoverCompetitors(project, opts = {}) {
  const f = opts.fetch || defaultFetch
  const out = []
  const keyword = opts.keyword || project.name
  const own = selfIdentity(project, opts.selfNames || [])
  if (project.type === 'dsh-plugin' || project.type === 'web-app' || project.type === 'engine') {
    // npm search
    try {
      const r = await f(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(keyword)}&size=10`)
      const j = await r.json()
      for (const o of j.objects || []) {
        const p = o.package || {}
        const owner = p.publisher?.username || p.publisher?.name || (Array.isArray(p.maintainers) && p.maintainers[0]?.username) || (Array.isArray(p.maintainers) && typeof p.maintainers[0] === 'string' ? p.maintainers[0].split(' ')[0] : '')
        if (own(p.name, p.links?.npm, owner)) continue
        out.push({ name: p.name, url: p.links?.npm || `https://npmjs.com/package/${p.name}`, description: p.description || '', keywords: p.keywords || [], date: p.date, owner })
      }
    } catch {}
    // GitHub topic/search
    try {
      const r = await f(`https://api.github.com/search/repositories?q=${encodeURIComponent(keyword)}&per_page=10`, { headers: opts.githubToken ? { Authorization: `Bearer ${opts.githubToken}` } : {} })
      const j = await r.json()
      for (const repo of j.items || []) {
        if (own(repo.full_name, repo.html_url, repo.owner?.login)) continue
        out.push({ name: repo.full_name, url: repo.html_url, stars: repo.stargazers_count, downloads: repo.forks_count, description: repo.description || '', tags: repo.topics || [], lastUpdate: repo.pushed_at, owner: repo.owner?.login })
      }
    } catch {}
  } else if (project.type === 'game') {
    // itch/Steam 标签浏览占位（需 API/凭据）
    try {
      const r = await f(`https://itch.io/api/1/x/games?search=${encodeURIComponent(keyword)}`)
      const j = await r.json()
      for (const g of j.games || []) {
        if (own(g.title, g.url, g.user?.username)) continue
        out.push({ name: g.title, url: g.url, description: g.short_text || '', tags: g.tags || [] })
      }
    } catch {}
  }
  // 标准化为 MarketCompetitor 形状（去重 by url；再次排除自身）
  const seen = new Set()
  const competitors = []
  for (const c of out) {
    if (!c.url || seen.has(c.url) || own(c.name, c.url, c.owner)) continue
    seen.add(c.url)
    competitors.push({
      id: `mc-${Date.now().toString(36)}-${competitors.length.toString(36).padStart(4, '0')}`,
      projectId: project.id, name: c.name, url: c.url,
      stars: c.stars, downloads: c.downloads, price: c.price,
      lastUpdate: c.lastUpdate || c.date, features: c.keywords || c.tags || [],
      tags: c.tags || [], rating: c.rating, fetchedAt: now(),
      _description: c.description,
    })
  }
  return competitors
}
