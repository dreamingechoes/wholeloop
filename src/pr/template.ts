// Use the team's headings and keep the complete recorded proof under wholeloop. Comparisons
// with the last generated text preserve edits to the team's sections across later refreshes.
import { markdownHeadings, markdownSection } from '../shared/markdown-headings.js'
import { withoutTaskBoxes } from './body.js'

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
const COMMENTS = /<!--[\s\S]*?-->/g
const stripComments = (text: string) => text.replace(COMMENTS, '')
const managed = (text: string) =>
  markdownHeadings(text).find(({ title, level }) => level === 2 && title === 'wholeloop')

function nest(text: string, levels: number): string {
  for (const { start, level } of markdownHeadings(text).reverse()) {
    const next = Math.min(6, Math.max(1, level + levels))
    const indent = /^ */.exec(text.slice(start))?.[0].length ?? 0
    const hash = start + indent
    text = `${text.slice(0, hash)}${'#'.repeat(next)}${text.slice(hash + level)}`
  }
  return text
}

// The proof's task boxes live in one place. Template sections can summarise the same results
// without adding a second checklist that the reviewer would have to tick separately.
function summary(text: string): string {
  for (const { start, after, title } of markdownHeadings(text).reverse())
    text = `${text.slice(0, start)}**${title}**\n${text.slice(after)}`
  return withoutTaskBoxes(text).trim()
}

function missing(title: string, instructions: string): string {
  const text = /\b(screenshots?|images?)\b/i.test(title)
    ? 'Not captured yet: the person provides screenshots before merging.'
    : 'Not recorded yet: the person provides this information before merging.'
  const hints = [...instructions.matchAll(COMMENTS)]
    .map(([comment]) => comment.slice(4, -3).trim())
    .filter(Boolean)
  return [text, ...hints].join('\n\n')
}

export function fillTemplate(template: string, generated: string, behaviour = ''): string {
  const clean = stripComments(template)
  const headings = markdownHeadings(clean)
  const note = generated.indexOf('\n<details>')
  const body = (note < 0 ? generated : generated.slice(0, note)).split('\n**Approvals:**')[0] ?? ''
  const lead = body.slice(0, markdownHeadings(body).find(({ level }) => level === 2)?.start).trim()
  const tail = generated.trimEnd().split('\n').at(-1) ?? ''
  const issue =
    /^Closes #\d+$/m.exec(lead)?.[0] ??
    (/^(?:Closes #\d+|Refs https?:\/\/\S+)$/.test(tail) ? tail : undefined)
  const sections = new Map([
    ['summary', lead.replace(/^Closes #\d+$/m, '').trim()],
    ['issue', issue ?? ''],
    ['changes', [behaviour, markdownSection(body, 'Changes')].filter(Boolean).join('\n\n')],
    [
      'checks',
      [
        markdownSection(body, 'Checks'),
        markdownSection(body, 'Acceptance criteria'),
        markdownSection(body, 'Person checks'),
      ]
        .filter(Boolean)
        .join('\n\n'),
    ],
    ['acceptance criteria', markdownSection(body, 'Acceptance criteria') ?? ''],
  ])
  const parts = [clean.slice(0, headings[0]?.start).trim()]
  for (const [index, heading] of headings.entries()) {
    const next = headings[index + 1]
    const own = clean.slice(heading.after, next?.start).trim()
    const key = normalize(heading.title)
    const alias = Object.keys(ALIASES).find((key) => ALIASES[key]?.test(heading.title))
    const recorded =
      sections.get(key) ?? (alias ? sections.get(alias) : markdownSection(body, heading.title))
    const container = next && next.level > heading.level
    const content = recorded
      ? key === 'launch notes' || key === 'before release'
        ? nest(recorded, heading.level - 2)
        : summary(recorded)
      : container
        ? ''
        : missing(heading.title, markdownSection(template, heading.title) ?? '')
    parts.push(`${'#'.repeat(heading.level)} ${heading.title}`, own, content)
  }
  // A template with its own release checklist carries the editable boxes there.
  const release = headings.some(({ title }) => normalize(title) === 'before release')
    ? markdownSection(body, 'Before release')
    : undefined
  const proof = release ? generated.replace(release, withoutTaskBoxes(release)) : generated
  parts.push('## wholeloop', nest(proof.trim(), 1))
  return `${parts.filter(Boolean).join('\n\n')}\n`
}

export interface SectionNote {
  section: string
  note: string
}

// Match only the template's headings. Generated subheadings and the managed proof are not
// editable sections. A legacy body without a comparison copy is treated conservatively.
function sectionContent(text: string, title: string, titles: Set<string>): string | undefined {
  const headings = markdownHeadings(text)
  const index = headings.findIndex((heading) => normalize(heading.title) === title)
  const heading = headings[index]
  if (!heading) return undefined
  const end = headings.slice(index + 1).find((heading) => titles.has(normalize(heading.title)))
  return text.slice(heading.after, end?.start).trim()
}

export function noteSection(template: string, section: string, note: string): string | undefined {
  const matches = markdownHeadings(stripComments(template)).filter(
    ({ title }) => normalize(title) === normalize(section),
  )
  const heading = matches[0]
  if (
    matches.length !== 1 ||
    !heading ||
    !stripComments(note).trim() ||
    markdownHeadings(note).some(({ level }) => level <= heading.level)
  )
    return undefined
  return heading.title
}

export function preserveTemplateEdits(
  template: string,
  generated: string,
  existing: string,
  previous: string | null,
  note?: SectionNote,
): string {
  const prefix = (text: string) => text.slice(0, managed(text)?.start)
  const current = prefix(existing)
  const baseline = previous === null ? null : prefix(previous)
  const fresh = prefix(generated)
  const templateHeadings = markdownHeadings(stripComments(template))
  const headings = markdownHeadings(fresh).filter((heading) =>
    templateHeadings.some(({ title, level }) => title === heading.title && level === heading.level),
  )
  const titles = new Set(headings.map(({ title }) => normalize(title)))
  let result = generated
  for (const [index, heading] of [...headings.entries()].reverse()) {
    const key = normalize(heading.title)
    if (headings.filter(({ title }) => normalize(title) === key).length !== 1) continue
    const end = headings[index + 1]?.start ?? fresh.length
    const old = stripComments(sectionContent(current, key, titles) ?? '').trim()
    const prior = baseline === null ? undefined : sectionContent(baseline, key, titles)
    const replacement =
      note && normalize(note.section) === key ? note.note : old && old !== prior ? old : undefined
    if (replacement !== undefined)
      result = `${result.slice(0, heading.after)}\n${stripComments(replacement)}\n\n${result.slice(end)}`
  }
  return result
}
