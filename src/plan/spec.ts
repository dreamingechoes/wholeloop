// The spec format: a short Markdown file with a little front matter. Parsing and validation are
// pure functions on its text, so wl plan and wl build agree on what an approvable spec is.
import { createHash } from 'node:crypto'
import { parseIssue } from '../shared/issue-number.js'
import {
  ACCEPTANCE_FORMS,
  CHECKED_BY_FORMS,
  checkedByPerson,
  criterionLines,
  HIDDEN_CHECK,
  parseCriterion,
  parseSuccessCriterion,
} from './criteria.js'
import { difficultyProblem } from './difficulty.js'
import { typeProblem } from './naming.js'
import { LAUNCH, MEASUREMENT, ROLLOUT, readPrdFields } from './prd-fields.js'

/**
 * What no spec can be approved without. A team can add to its template, and cannot take these away.
 */
export const REQUIRED_SECTIONS = ['Goal', 'Acceptance criteria', 'Checks'] as const
export const SECTIONS = [
  'Goal',
  'Context',
  'Acceptance criteria',
  'Out of scope',
  'Checks',
  'Open questions',
] as const

/** Optional: how to tell, after release, whether the change did what it was meant to (#90). */
export const SUCCESS = 'Success'

export interface Spec {
  frontMatter: Record<string, string>
  title: string
  sections: Map<string, string>
  body: string
}

/** The built-in shape, which the plan skill writes and wl template prints as a start. */
export const specTemplate = () => `# <A short title>

## Goal
<One or two sentences: what changes for the user or the code.>

## Context
<What exists today and why this is needed.>

## Acceptance criteria
- [ ] <Observable result> — checked by <a test name, a command, or the person>

## Success
- [ ] <How to tell after release that it worked> — checked by <a command, or the person>

## Out of scope
- <What this change deliberately does not do.>

## Checks
<The commands that prove it, normally those wl check runs, plus any new test to add.>

## Open questions
`

// A comment that starts its line guides whoever writes the document, and is not content. One in
// the middle of a line stays, because a criterion's command can search for it. Lines are kept so
// that a masked text and its original can be read side by side.
const BLOCK_COMMENTS =
  /(^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:^[ \t]*\2|(?![\s\S])))|^[ \t]*(?:<!--(?:(?!-->)[\s\S])*-->[ \t]*)+$/gm

/**
 * The text without its HTML comments, and with the same number of lines so that a finding names the
 * right one. What is in a code block stays.
 */
export const withoutComments = (text: string) =>
  text.replace(BLOCK_COMMENTS, (match, fence) => fence ?? match.replace(/[^\n]/g, ''))

/** The sections of a body, with their content read from the same lines of `source`. */
export function sectionsOf(body: string, source = body): Map<string, string> {
  const sections = new Map<string, string>()
  const lines = source.split('\n')
  let current: string | null = null
  let start = 0
  const flush = (end: number) => {
    if (current) sections.set(current, lines.slice(start, end).join('\n').trim())
  }
  const read = body.split('\n')
  read.forEach((line, index) => {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (!heading?.[1]) return
    flush(index)
    current = heading[1]
    start = index + 1
  })
  flush(read.length)
  return sections
}

/** Read a spec. It never fails: what is missing is empty, and `approvalProblems` says it. */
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
  const content = withoutComments(body)
  const title = /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? ''
  return { frontMatter, title, sections: sectionsOf(content), body }
}

// Code spans are literal text: `<time>` names an HTML element, not a gap to fill in (#36).
const withoutCode = (text: string) =>
  text.replace(/(`+)[^`]*?\1/g, (span) => span.replace(/[^\n]/g, ' '))
const PLACEHOLDER = /<[^>\n]+>/
const isPlaceholder = (text: string) => PLACEHOLDER.test(withoutCode(text))

/**
 * The first line with a `<placeholder>` that nobody filled in. What is in backticks is meant as it
 * is.
 */
export function placeholderLine(text: string): string | undefined {
  const index = withoutCode(text)
    .split('\n')
    .findIndex((line) => PLACEHOLDER.test(line))
  return text.split('\n')[index]
}

/** How that line is told, with the way out for somebody who meant it. */
export const placeholderProblem = (name: string, line: string) =>
  `${name} still contains a <placeholder>: ${JSON.stringify(line.trim())}. Text meant literally goes in backticks.`
const MAX_CRITERIA = 7
export const STILL_OPEN = 'Open questions must be resolved and emptied before approval.'

/** Whether a section says nothing, also when it has `None` or `N/A`. */
export const isEmpty = (text: string | undefined) =>
  !text?.trim() || /^(none|n\/a|-)\.?$/i.test(text.trim())

/** What keeps the measurement, the rollout and the launch of a document from being read. */
function optionalProblems(spec: Spec): string[] {
  const problems: string[] = []
  const optionalPrd = new Map<string, string>()
  for (const name of [MEASUREMENT, ROLLOUT, LAUNCH]) {
    const text = spec.sections.get(name)
    if (text === undefined) continue
    const line = placeholderLine(text)
    if (!text || /^N\/A\s*$/i.test(text)) problems.push(`${name} is empty.`)
    else if (line) problems.push(placeholderProblem(name, line))
    else optionalPrd.set(name, text)
  }
  problems.push(...readPrdFields(optionalPrd).problems)
  return problems
}

function successProblems(spec: Spec): string[] {
  const problems: string[] = []
  // Success is checked after release by wl learn, so its lines take the same forms (#90).
  const success = spec.sections.get(SUCCESS)
  if (success !== undefined && !isEmpty(success)) {
    const lines = criterionLines(success)
    const line = placeholderLine(success)
    if (line) problems.push(placeholderProblem(SUCCESS, line))
    // Prose under Success was refused with only the bare form, and the agent guessed at it (#109).
    if (!lines.length)
      problems.push(
        'Success must be a checklist, one line per check, such as: - [ ] The new page answers — checked by command "curl -fsSL https://example.com/new-page".',
      )
    lines.forEach((line, index) => {
      const criterion = parseSuccessCriterion(line)
      if (!criterion && !isPlaceholder(line))
        problems.push(
          `Success check ${index + 1} does not end with a recognised check. End it with ${CHECKED_BY_FORMS}, or — checked by metric "<name>" <target>.`,
        )
      if (criterion && HIDDEN_CHECK.test(criterion.text))
        problems.push(hiddenCheck(`Success check ${index + 1}`))
      // Success is read after release from the production origin; no app runs then.
      if (criterion?.checks.some((check) => check.kind === 'app'))
        problems.push(
          `Success check ${index + 1} is checked by app command, which runs only during the build. Check Success against the production origin with — checked by command "<command>".`,
        )
    })
  }
  return problems
}

/** What a document needs before anyone can measure with it, whoever built the change (#591). */
export const measuredProblems = (spec: Spec) => [
  ...(spec.title && !isPlaceholder(spec.title) ? [] : ['It needs a title (# Title).']),
  ...optionalProblems(spec),
  ...successProblems(spec),
]

/**
 * Every reason the spec cannot be approved yet; empty when it can. `hasChecks` says whether wl
 * has any check to run in the repository, which the spec alone cannot tell.
 */
export function approvalProblems(spec: Spec, hasChecks = true): string[] {
  const problems: string[] = []
  problems.push(...optionalProblems(spec))
  if (!spec.title) problems.push('The spec needs a title (# Title).')
  else if (isPlaceholder(spec.title)) problems.push(placeholderProblem('Title', `# ${spec.title}`))
  for (const name of REQUIRED_SECTIONS) {
    const content = spec.sections.get(name)
    const line = placeholderLine(content ?? '')
    if (isEmpty(content)) problems.push(`${name} is empty.`)
    else if (line) problems.push(placeholderProblem(name, line))
  }
  const lines = criterionLines(spec.sections.get('Acceptance criteria') ?? '')
  if (!lines.length && !isEmpty(spec.sections.get('Acceptance criteria')))
    problems.push('Acceptance criteria must be a checklist (- [ ] ...).')
  if (lines.length > MAX_CRITERIA)
    problems.push(
      `There are ${lines.length} acceptance criteria. Keep it to ${MAX_CRITERIA} at most, or split the work into smaller specs.`,
    )
  const criteria = lines.map((line, index) => {
    // A lost line break joins two criteria; each needs its own line and its own result.
    if (/-\s*\[[ x]\]/i.test(withoutCode(line)))
      problems.push(
        `Acceptance criterion ${index + 1} holds two criteria on one line. Put each on its own line.`,
      )
    const criterion = parseCriterion(line)
    // A placeholder is already reported for the whole section; one problem per cause is enough.
    if (!criterion && !isPlaceholder(line))
      problems.push(
        `Acceptance criterion ${index + 1} does not end with a recognised check. End it with ${ACCEPTANCE_FORMS}, joined by "and" when there are several.`,
      )
    if (criterion && HIDDEN_CHECK.test(criterion.text))
      problems.push(hiddenCheck(`Acceptance criterion ${index + 1}`))
    return criterion
  })
  if (criteria.length && criteria.every((criterion) => criterion && checkedByPerson(criterion)))
    problems.push(
      'Every criterion is checked by the person. Check at least one with a test or a command, such as — checked by command "<command>".',
    )
  problems.push(...successProblems(spec))
  if (!hasChecks)
    problems.push(
      'wl has no check to run in this repository. Ask the person which command proves a change works, then declare it with wl config add-check <name> "<command>".',
    )
  const { type, issue, difficulty } = spec.frontMatter
  const badLevel = difficulty === undefined ? null : difficultyProblem(difficulty)
  if (badLevel) problems.push(badLevel)
  const badType = type === undefined ? null : typeProblem(type)
  if (badType) problems.push(badType)
  if (issue !== undefined && parseIssue(issue) === null)
    problems.push('The issue must be a positive number, such as issue: 42.')
  if (
    !isEmpty(spec.sections.get('Open questions')) &&
    !isPlaceholder(spec.sections.get('Open questions') ?? '')
  )
    problems.push(STILL_OPEN)
  return problems
}

/** What identifies the text of a plan without its front matter, which `wl` changes by itself. */
export function bodyHash(spec: Spec): string {
  return createHash('sha256').update(spec.body).digest('hex')
}

/** Rehearsal can revise Success alone without changing what the build had to prove (#235). */
export function bodyWithoutSuccess(spec: Spec): string {
  return spec.body
    .split(/(?=^##[ \t]+)/m)
    .filter((section) => !/^##[ \t]+Success[ \t]*(?:\r?\n|$)/.test(section))
    .map((section) => section.trimEnd())
    .join('\n')
}

/** Rewrites the front matter with the given fields, keeping the body byte for byte. */
export function withFrontMatter(text: string, fields: Record<string, string>): string {
  const spec = parseSpec(text)
  const merged = { ...spec.frontMatter, ...fields }
  const lines = Object.entries(merged).map(([key, value]) => `${key}: ${value}`)
  return `---\n${lines.join('\n')}\n---\n${spec.body}`
}

/** wl would never run a check left in a criterion's text, so approval names it (#268). */
const hiddenCheck = (where: string) =>
  `${where} has a check in its text that wl would never run. Join every check at the end with "and", such as — checked by command "a" and command "b".`
