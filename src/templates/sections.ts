// What a template asks for, as pure functions on its text: the sections wl reads must stay, and
// every section a team adds needs an answer before a plan is approved (#468).
import { prdSections } from '../plan/prd.js'
import { MEASUREMENT, notApplicable, ROLLOUT, SCOPES } from '../plan/prd-fields.js'
import {
  isEmpty,
  parseSpec,
  placeholderLine,
  placeholderProblem,
  REQUIRED_SECTIONS,
  SECTIONS,
  type Spec,
  SUCCESS,
  specTemplate,
} from '../plan/spec.js'

export const DOCUMENTS = ['spec', 'prd', 'pull-request', 'issue'] as const
export type Document = (typeof DOCUMENTS)[number]

/** The name of the copy a plan keeps, next to its spec and in its record. */
export const TEMPLATE_FILE = 'template.md'

const REQUIRED: Record<Document, readonly string[]> = {
  spec: REQUIRED_SECTIONS,
  prd: ['Problem', 'Goal', 'Acceptance', 'Slices'],
  'pull-request': [],
  // The factory and a plan that starts from the issue look for the criteria by this name.
  issue: ['Acceptance criteria'],
}

const headings = (template: string) => [...parseSpec(template).sections.keys()]

/** Why a template cannot be used, or nothing when it can. */
export function templateProblem(document: Document, text: string): string | undefined {
  if (!text.trim()) return 'it is empty'
  const present = headings(text)
  const missing = REQUIRED[document].filter((name) => !present.includes(name))
  return missing.length
    ? `it has no ${missing.map((name) => `## ${name}`).join(', ')}, which wl reads`
    : undefined
}

// Their own checks already judge what these sections say, so only their absence is added here.
const CHECKED = new Set<string>([MEASUREMENT, ROLLOUT, 'Launch'])
const ANSWER = 'The template asks for it: fill it in, or answer N/A — <reason>.'

/** The sections a template adds that a plan leaves without an answer. */
export function unansweredSections(
  document: 'spec' | 'prd',
  template: string | null,
  spec: Spec,
): string[] {
  if (template === null) return []
  const known: readonly string[] =
    document === 'spec' ? [...SECTIONS, SUCCESS] : [...prdSections(null), SCOPES]
  return headings(template)
    .filter((name) => !known.includes(name))
    .flatMap((name) => {
      const text = spec.sections.get(name)
      if (text === undefined) return [`${name} is missing. ${ANSWER}`]
      if (CHECKED.has(name)) return []
      if (isEmpty(text) || (/^N\/A\b[\s—–-]*$/i.test(text) && !notApplicable(text)))
        return [`${name} is empty. ${ANSWER}`]
      const line = placeholderLine(text)
      return line === undefined ? [] : [placeholderProblem(name, line)]
    })
}

/** What wl can fill in an issue, in the order of the built-in shape. */
export const ISSUE_SECTIONS = [
  'Problem',
  'What this delivers',
  'Acceptance criteria',
  'Out of scope',
  'Good to know',
  'Measures',
  'Waits for',
] as const

const ISSUE = `## Problem
<!-- Why this part is needed: the Why line of its slice, or the problem of the whole plan. -->

## What this delivers
<!-- What the slice delivers. -->

## Acceptance criteria
<!-- The criteria that the slice covers. -->

## Out of scope
<!-- The Leaves out line of its slice. -->

## Good to know
<!-- Its Risk line, and the flag and the scope that it has. -->

## Measures
<!-- The metrics that the slice instruments. -->

## Waits for
<!-- The issues that come before it. A part without content is left out of the issue. -->
`

const PULL_REQUEST = `## Summary
<!-- What was wrong or missing, in one to three sentences. -->

## What changes
<!-- What is different for the people who use it, and the files that changed. -->

## How to try it
<!-- Steps for the reviewer. wl does not run them. -->

## Alternatives rejected
<!-- What was not done, and why. -->

## Acceptance criteria
<!-- Each criterion with its evidence. What wl could not verify is left for the reviewer. -->

## Checks
<!-- The checks that ran, and their results. -->
`

/** The shape of today as a template, ready to save and edit. */
export function builtInTemplate(document: Document): string {
  if (document === 'spec') return specTemplate()
  if (document === 'pull-request') return PULL_REQUEST
  if (document === 'issue') return ISSUE
  return `${['# <A short title>', ...prdSections(null, true)].join('\n\n')}\n`
}
