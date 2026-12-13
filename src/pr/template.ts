// Use the team's headings where possible and keep the complete recorded proof under wholeloop.
import { markdownHeadings } from '../shared/markdown-headings.js'

const ALIASES: Record<string, RegExp> = {
  summary: /\b(summary|description|why|motivation|context|purpose|overview|problem)\b/i,
  issue: /\b(issue|ticket|tracking|related)\b/i,
  changes: /\b(changes|implementation|solution|what)\b/i,
  checks: /\b(checks|tests?|testing|verification|validation|verified|tested)\b/i,
  'acceptance criteria': /\b(acceptance|review checklist|reviewer checklist)\b/i,
}
const normalize = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function nest(text: string, levels: number): string {
  if (!levels) return text
  const headings = markdownHeadings(text).reverse()
  for (const { start, level } of headings) {
    const next = Math.min(6, Math.max(1, level + levels))
    const indent = /^ */.exec(text.slice(start))?.[0].length ?? 0
    const hash = start + indent
    text = `${text.slice(0, hash)}${'#'.repeat(next)}${text.slice(hash + level)}`
  }
  return text
}

export function fillTemplate(template: string, generated: string): string {
  const note = generated.indexOf('\n<details>')
  const body = note < 0 ? generated : generated.slice(0, note)
  const sections = markdownHeadings(body).filter(({ level }) => level === 2)
  const lead = body.slice(0, sections[0]?.start).trim()
  const issue = /^Closes #\d+$/m.exec(lead)?.[0]
  const original = [
    { title: 'Summary', body: lead.replace(/^Closes #\d+$/m, '').trim() },
    ...(issue ? [{ title: 'Issue', body: issue }] : []),
    ...sections.map((section, index) => ({
      title: section.title,
      body: body.slice(section.after, sections[index + 1]?.start).trim(),
    })),
  ]
  const headings = markdownHeadings(template)
  const inserted = new Map<number, string[]>()
  const remaining: string[] = []
  for (const { title, body: text } of original) {
    if (!text) continue
    const key = normalize(title)
    const match = headings.findIndex((heading) => normalize(heading.title) === key)
    const index =
      match >= 0 ? match : headings.findIndex((heading) => ALIASES[key]?.test(heading.title))
    const target = headings[index]
    if (target) {
      const end = headings[index + 1]?.start ?? template.length
      inserted.set(end, [...(inserted.get(end) ?? []), nest(text, target.level - 2)])
    } else remaining.push(`### ${title}\n\n${nest(text, 1)}`)
  }
  if (note >= 0) remaining.push(generated.slice(note).trim())
  for (const [at, text] of [...inserted].sort(([a], [b]) => b - a))
    template = `${template.slice(0, at).trimEnd()}\n\n${text.join('\n\n')}\n\n${template.slice(at)}`
  return `${template.trimEnd()}${remaining.length ? `\n\n## wholeloop\n\n${remaining.join('\n\n')}` : ''}\n`
}
