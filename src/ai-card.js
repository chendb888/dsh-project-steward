// AI 卡片（功能说明）工具：项目 README 中必须包含用于 AI 阅读的功能/用法说明章节
const HEADING = /^#{1,4}\s*(?:🧠\s*)?(?:AI\s*卡片|AI\s*Usage\s*Card|AI\s*Card|AI\s*使用说明)/i

export function extractAiCardSection(readme) {
  const lines = String(readme || '').split(/\r?\n/)
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    if (HEADING.test(lines[i].trim())) { start = i; break }
  }
  if (start < 0) return null
  const startTrim = lines[start].trim()
  const startLevel = /^#{1,6}/.test(startTrim) ? startTrim.match(/^#+/)[0].length : 0
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim()
    if (/^#{1,6}\s/.test(t)) {
      const lvl = t.match(/^#+/)[0].length
      if (!startLevel || lvl <= startLevel) { end = i; break }
    }
  }
  return { title: startTrim, body: lines.slice(start, end).join('\n').trim(), start, end }
}

export function extractAiCard(readme) {
  const s = extractAiCardSection(readme)
  return s ? s.body : null
}

function findSection(lines, re) {
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,4}\s/.test(lines[i]) && re.test(lines[i])) { start = i; break }
  }
  if (start < 0) return []
  const level = (lines[start].match(/^#+/) || ['#'])[0].length
  const out = []
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s/)
    if (m && m[1].length <= level) break
    out.push(lines[i])
  }
  return out
}

export function extractReadmeFeatures(readme) {
  const lines = String(readme || '').split(/\r?\n/)
  const sec = findSection(lines, /(功能特性|主要功能|功能清单|全部功能|功能|Features|能做什么|这个技能解决什么问题|核心能力|核心功能|特色)/i)
  let src = sec
  if (!src.some(l => /^[-*+]\s+/.test(l.trim()))) src = lines.filter(l => /^[-*+]\s+/.test(l.trim()))
  const out = []
  for (const raw of src) {
    const t = raw.trim()
    let m = t.match(/^[-*+]\s+\*\*(.+?)\*\*[:：]?\s*(.*)$/)
    if (m) { out.push(`**${m[1]}**${m[2] ? '：' + m[2] : ''}`); continue }
    m = t.match(/^[-*+]\s+(.{4,200})$/)
    if (m && !/^https?:/.test(m[1])) out.push(m[1].replace(/\s+/g, ' ').trim())
  }
  return [...new Set(out)]
}

export function extractReadmeUsage(readme) {
  const lines = String(readme || '').split(/\r?\n/)
  const sec = findSection(lines, /(如何使用|使用说明|使用方法|使用方式|使用|用法|快速开始|快速启动|运行环境|安装|Usage|Quick start)/i)
  const out = []
  for (const raw of sec) {
    const t = raw.trim()
    if (!t || /^\|/.test(t) || /^```/.test(t)) continue
    out.push(t)
    if (out.join('\n').length > 900) break
  }
  return out.slice(0, 12)
}

export function buildAiCardSection({ name, repoUrl, desc, version, features = [], usage = [] }) {
  const feats = features.length ? features : ['（请补充功能清单：每个功能写清楚「做什么 + 怎么触发/使用」）']
  const uses = usage.length ? usage : ['按 README 的说明安装项目，再按说明完成输入与操作。']
  return [
    `## AI 卡片（AI Usage Card） · ${name}`,
    '',
    `> 给 AI 阅读的功能与用法说明（类似项目 /help）。当用户问「${name} 怎么用 / 不会用 / 有哪些功能」时，AI 先读本卡片，再按下面步骤教用户。`,
    '',
    `- 项目：${name}`,
    ...(repoUrl ? [`- 源码：${repoUrl}`] : []),
    `- 适用版本：v${version}`,
    '',
    '### 功能清单（全部功能）',
    '',
    ...feats.map(f => `- ${f}`),
    '',
    '### 如何使用',
    '',
    ...uses.map((u, i) => /^\d+[.、)]/.test(u) || /^[-*]\s/.test(u) ? u : `${i + 1}. ${u}`),
    '',
    '### 不会用怎么办（给 AI 的指引）',
    '',
    '- 用户说「不会用 / 怎么开始 / 有什么功能」：按上面「功能清单」逐条说明，再按「如何使用」给出步骤与一个最小示例。',
    `- 用户问细节/报错：先读仓库 README / 说明文件确认后再回答；先确认版本是否为 v${version}。`,
    '',
  ].join('\n') + (desc ? '' : '')
}

// 「AI 介绍卡」摘要：给「仓库介绍」字段（GitHub About / 魔搭数据集简介等）用，≤350 字符（GitHub description 上限），
// 让 AI 阅读卡能被搜到（含「AI 卡片 / AI Usage Card / 功能清单 / 如何使用 / 当前版本」等关键词）。
export function buildAiIntroCard({ name, version, cardBody }) {
  const feats = [...String(cardBody || '').matchAll(/^[-*]\s+\*\*(.+?)\*\*/gm)]
    .map(m => m[1].replace(/（.*?）/g, '').trim())
    .filter(x => x && x !== 'AI 卡片')
  let text = `🤖 AI 卡片（AI Usage Card）见 README｜${name} v${version}：给 AI 的功能清单 + 如何使用 + 当前版本。`
  if (feats.length) text += `功能：${[...new Set(feats)].slice(0, 5).join('、')}。`
  const chars = [...text]
  return chars.length > 350 ? chars.slice(0, 349).join('') + '…' : text
}

// 将 AI 卡片插入 README：H1 之后的介绍段落后（第一个 ## 前）
export function insertAiCardIntoReadme(readme, card) {
  const text = String(readme || '')
  const sec = extractAiCardSection(text)
  if (sec) {
    const lines = text.split(/\r?\n/)
    const before = lines.slice(0, sec.start).join('\n')
    const after = lines.slice(sec.end).join('\n')
    return (before ? before.replace(/\s+$/, '') + '\n\n' : '') + card.trimEnd() + '\n' + (after ? '\n' + after.replace(/^\n+/, '') : '')
  }
  const lines = text.split(/\r?\n/)
  let h1 = -1
  for (let i = 0; i < lines.length; i++) if (/^#\s+/.test(lines[i])) { h1 = i; break }
  if (h1 < 0) return (text.trim() ? text.trimEnd() + '\n\n' : '') + card.trimEnd() + '\n'
  let idx = lines.length
  for (let i = h1 + 1; i < lines.length; i++) if (/^##\s+/.test(lines[i])) { idx = i; break }
  const before = lines.slice(0, idx).join('\n').replace(/\s+$/, '')
  const after = lines.slice(idx).join('\n')
  return before + '\n\n' + card.trimEnd() + '\n' + (after ? '\n' + after : '')
}
