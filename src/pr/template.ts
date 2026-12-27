// Allocate each recorded section once. Comparisons
// with the last generated text preserve edits to the team's sections across later refreshes.

import { markdownHeadings, markdownSection } from '../shared/markdown-headings.js'
import { FILES } from './body.js'
import { REJECTED, TRY, WHAT } from './summary.js'

const ALIASES: Record<string, RegExp> = {
  summary: /\b(summary|description|why|motivation|context|purpose|overview|problem)\b/i,
  'how to try it': /\b(how to (?:try|test|verify)|steps|testing instructions|manual test)/i,
  issue: /\b(issue|ticket|tracking|related)\b/i,
  changes: /\b(changes|implementation|solution|what)\b/i,
  'acceptance criteria': /\b(acceptance|review checklist|reviewer checklist)\b/i,
  approvals: /\b(approvals?|policy decisions?)\b/i,
  verify: /\b(verify|verification level)\b/i,
  success: /\bsuccess\b/i,
  'full spec': /^spec$|\b(full spec(?:ification)?|specification|approved spec)\b/i,
  checks: /\b(checks|tests?|testing|verification|validation|verified|tested|checked)\b/i,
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

/** Move every heading of a text up or down, so that it fits under another one. */
export function nest(text: string, levels: number): string {
  for (const { start, level } of markdownHeadings(text).reverse()) {
    const next = Math.min(6, Math.max(1, level + levels))
    const indent = /^ */.exec(text.slice(start))?.[0].length ?? 0
    const hash = start + indent
    text = `${text.slice(0, hash)}${'#'.repeat(next)}${text.slice(hash + level)}`
  }
  return text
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

/** The sections of the summary go where a team already has that part (#562). */
const SAME: Record<string, string> = {
  [normalize(WHAT)]: 'changes',
  [normalize(FILES)]: 'changes',
}
const FALLBACK: Record<string, string> = {
  [normalize(TRY)]: 'checks',
  [normalize(REJECTED)]: 'summary',
}

interface Block {
  key: string
  text: string
  heading?: string
  fallback?: string
}

function recordedBlocks(generated: string, behaviour: string) {
  const detail = generated.indexOf('\n<details><summary>Full spec</summary>')
  const end = detail < 0 ? -1 : generated.lastIndexOf('\n</details>') + '</details>'.length + 1
  const fullSpec = detail < 0 ? '' : generated.slice(detail, end).trim()
  const tail = detail < 0 ? '' : generated.slice(end).trim()
  const main = detail < 0 ? generated : generated.slice(0, detail)
  const approvals = /^\*\*Approvals:\*\* .+$/m.exec(main)?.[0]
  const verify = /^\*\*Verify:\*\* .+$/m.exec(main)?.[0]
  const body = main.replace(/^\*\*(?:Approvals|Verify):\*\* .+$/gm, '').trim()
  const headings = markdownHeadings(body).filter(({ level }) => level === 2)
  const lead = body.slice(0, headings[0]?.start).trim()
  const issue = /^(?:Closes #\d+|Refs \S+)$/m.exec(lead)?.[0]
  const reason = (issue ? lead.replace(issue, '') : lead).trim()
  const changes = behaviour
    .split(/\n\n+/)
    .filter((paragraph) => paragraph.trim() !== reason)
    .join('\n\n')
    .trim()
  const blocks: Block[] = [
    { key: 'summary', text: reason },
    {
      key: 'issue',
      text: issue ?? (tail ? 'See the tracker reference at the end of the description.' : ''),
    },
    ...headings.map((heading, index) => {
      const title = normalize(heading.title)
      const key = SAME[title] ?? title
      const content = body.slice(heading.after, headings[index + 1]?.start).trim()
      return {
        key,
        heading: heading.title,
        text:
          title === 'changes' || title === normalize(FILES)
            ? [changes, content].filter(Boolean).join('\n\n')
            : content,
        ...(key === 'acceptance criteria' || key === 'person checks' ? { fallback: 'checks' } : {}),
        ...(FALLBACK[key] ? { fallback: FALLBACK[key] } : {}),
        ...(key === 'policy decisions' ? { fallback: 'approvals' } : {}),
      }
    }),
    ...(approvals ? [{ key: 'approvals', text: approvals }] : []),
    ...(verify ? [{ key: 'verify', text: verify }] : []),
    ...(fullSpec ? [{ key: 'full spec', text: fullSpec }] : []),
  ]
  if (changes && !blocks.some(({ key }) => key === 'changes'))
    blocks.push({ key: 'changes', text: changes })
  return { blocks, tail, issue }
}

/**
 * The template of the team with each recorded section in its place. What has no place goes at the
 * end, and nothing is lost.
 */
export function fillTemplate(template: string, generated: string, behaviour = ''): string {
  const clean = stripComments(template)
  const headings = markdownHeadings(clean)
  const { blocks, tail, issue } = recordedBlocks(generated, behaviour)
  const sectionFor = (key: string) => {
    const exact = headings.findIndex(({ title }) => normalize(title) === key)
    if (exact >= 0) return exact
    return headings.findIndex(({ title }) => {
      const match = Object.keys(ALIASES).find((alias) => ALIASES[alias]?.test(title))
      return match === key
    })
  }
  const assigned = new Map<number, Block[]>()
  const remaining: string[] = []
  for (const block of blocks) {
    if (!block.text) continue
    let index = sectionFor(block.key)
    if (index < 0 && block.fallback) index = sectionFor(block.fallback)
    if (index >= 0) assigned.set(index, [...(assigned.get(index) ?? []), block])
    else if (block.key !== 'issue' || issue)
      remaining.push(block.heading ? `### ${block.heading}\n${nest(block.text, 1)}` : block.text)
  }
  const parts = [clean.slice(0, headings[0]?.start).trim()]
  for (const [index, heading] of headings.entries()) {
    const next = headings[index + 1]
    const own = clean.slice(heading.after, next?.start).trim()
    const recorded = assigned.get(index)
    const container = next && next.level > heading.level
    const content = recorded?.length
      ? [...recorded]
          .sort((a, b) => Number(b.key === 'checks') - Number(a.key === 'checks'))
          // Real subheadings keep the reviewer's boxes readable by wl release.
          .map((block) =>
            block.key === 'full spec' ? block.text : nest(block.text, heading.level - 2),
          )
          .join('\n\n')
      : container
        ? ''
        : missing(heading.title, markdownSection(template, heading.title) ?? '')
    parts.push(`${'#'.repeat(heading.level)} ${heading.title}`, own, content)
  }
  // Keep the marker even if every block has a home; refreshes compare only the team's sections.
  parts.push('## wholeloop', ...remaining, tail)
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

/**
 * The heading where a note goes, or undefined when it is not there once, or when the note would
 * break the sections that follow.
 */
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

/**
 * The new text with the sections that somebody changed since the last time. Without the last text,
 * anything that is there counts as theirs.
 */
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
