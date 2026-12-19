// 版本更新说明提取：从 CHANGELOG.md 中按版本号取出完整一节（含标题）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function extractVersionSection(root, version) {
  try {
    const cl = readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
    return sectionOfText(cl, version)
  } catch { return null }
}

export function sectionOfText(cl, version) {
  if (!cl || !version) return null
  const lines = String(cl).split(/\r?\n/)
  const esc = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // 标题形式：## [1.2.3] / ### 1.2.3 / ## v1.2.3（大小写不敏感，允许后缀）
  const re = new RegExp('^#{1,4}\\s*\\[?v?' + esc + '\\]?(?=[\\s（(\\-–—:/]|$)', 'i')
  let start = lines.findIndex(l => re.test(l.trim()))
  if (start < 0) {
    // 旧格式：没有 ## 标题，找 "版本号" 开头的行
    const loose = new RegExp('^\\s*\\[?v?' + esc + '\\]?(?=[\\s（(\\-–—:/]|$)', 'i')
    start = lines.findIndex(l => loose.test(l))
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,4}\s/.test(lines[i].trim())) { end = i; break }
  }
  return lines.slice(start, end).join('\n').trim()
}
