// AI 卡片（功能说明）提取：项目 README 中必须包含用于 AI 阅读的功能/用法说明章节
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
  return { title: startTrim, body: lines.slice(start, end).join('\n').trim() }
}

export function extractAiCard(readme) {
  const s = extractAiCardSection(readme)
  return s ? s.body : null
}
