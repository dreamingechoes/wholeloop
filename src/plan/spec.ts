// The spec format: a short Markdown file with a little front matter. Parsing and validation are
// pure functions on its text, so wl plan and wl build agree on what an approvable spec is.
import { createHash } from 'node:crypto'

export const REQUIRED_SECTIONS = ['Goal', 'Acceptance criteria', 'Checks'] as const
export const SECTIONS = [
  'Goal',
  'Context',
  'Acceptance criteria',
  'Out of scope',
  'Checks',
  'Open questions',
] as const

export interface Spec {
  frontMatter: Record<string, string>
  title: string
  sections: Map<string, string>
  body: string
}

/** Lowercase ASCII words joined by hyphens, at most 40 characters, cut on a word boundary. */
export function slugify(idea: string): string {
  const words = idea
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  let slug = ''
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word
    if (next.length > 40) break
    slug = next
  }
  return slug || words[0]?.slice(0, 40) || 'work'
}

export function template(slug: string, idea: string): string {
  return `---
slug: ${slug}
status: draft
---
# ${idea.trim().replace(/\s+/g, ' ')}

## Goal
<One or two sentences: what changes for the user or the code.>

## Context
${idea.trim()}

## Acceptance criteria
- [ ] <Observable result> — checked by <a test name, a command, or the person>

## Out of scope
- <What this change deliberately does not do.>

## Checks
<The commands that prove it, normally those wl check runs, plus any new test to add.>

## Open questions
<Empty when approved.>
`
}

export function parseSpec(text: string): Spec {
  const frontMatter: Record<string, string> = {}
  let body = text
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (match) {
    for (const line of (match[1] ?? '').split('\n')) {
      const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
      if (pair?.[1]) frontMatter[pair[1]] = pair[2] ?? ''
    }
    body = text.slice(match[0].length)
  }
  const title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? ''
  const sections = new Map<string, string>()
  let current: string | null = null
  const lines: string[] = []
  const flush = () => {
    if (current) sections.set(current, lines.join('\n').trim())
    lines.length = 0
  }
  for (const line of body.split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading?.[1]) {
      flush()
      current = heading[1]
    } else if (current) lines.push(line)
  }
  flush()
  return { frontMatter, title, sections, body }
}

const isPlaceholder = (text: string) => /<[^>\n]+>/.test(text)
const isEmpty = (text: string | undefined) =>
  !text?.trim() || /^(none|n\/a|-)\.?$/i.test(text.trim())

/** Every reason the spec cannot be approved yet; empty when it can. */
export function approvalProblems(spec: Spec): string[] {
  const problems: string[] = []
  if (!spec.title || isPlaceholder(spec.title)) problems.push('The spec needs a title (# Title).')
  for (const name of REQUIRED_SECTIONS) {
    const content = spec.sections.get(name)
    if (isEmpty(content)) problems.push(`${name} is empty.`)
    else if (isPlaceholder(content ?? '')) problems.push(`${name} still contains a <placeholder>.`)
  }
  const criteria = (spec.sections.get('Acceptance criteria') ?? '')
    .split('\n')
    .filter((line) => /^\s*-\s*\[[ x]\]/i.test(line))
  if (!criteria.length && !isEmpty(spec.sections.get('Acceptance criteria')))
    problems.push('Acceptance criteria must be a checklist (- [ ] ...).')
  criteria.forEach((line, index) => {
    if (!/checked by/i.test(line))
      problems.push(
        `Acceptance criterion ${index + 1} does not say how it is checked ("— checked by ...").`,
      )
  })
  if (
    !isEmpty(spec.sections.get('Open questions')) &&
    !isPlaceholder(spec.sections.get('Open questions') ?? '')
  )
    problems.push('Open questions must be resolved and emptied before approval.')
  return problems
}

export function bodyHash(spec: Spec): string {
  return createHash('sha256').update(spec.body).digest('hex')
}

/** Rewrites the front matter with the given fields, keeping the body byte for byte. */
export function withFrontMatter(text: string, fields: Record<string, string>): string {
  const spec = parseSpec(text)
  const merged = { ...spec.frontMatter, ...fields }
  const lines = Object.entries(merged).map(([key, value]) => `${key}: ${value}`)
  return `---\n${lines.join('\n')}\n---\n${spec.body}`
}
