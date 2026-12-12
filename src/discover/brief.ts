// A researched question's brief (#254): four fixed sections, and findings that say where they come
// from. Pure, so wl discover finish and the tests agree on what a finished brief is.
import { evidenceItems } from '../frame/problem.js'
import { parseSpec } from '../plan/spec.js'

export const BRIEF_SECTIONS = ['Question', 'Answer', 'Findings', 'Unknowns'] as const

/** The same rule as a frame's evidence: a finding names its source after "Source:" (#242). */
const SOURCE = /\bsource:\s*\S/i

export interface Brief {
  title: string
  sections: Map<string, string>
}

export function parseBrief(text: string): Brief {
  const { title, sections } = parseSpec(text)
  return { title, sections }
}

/** The findings, one per list item, with their continuation lines folded in. */
export const findingItems = evidenceItems

/** What keeps a brief from being finished, one line each; empty when it can be. */
export function briefProblems(brief: Brief): string[] {
  const problems: string[] = []
  if (!brief.title) problems.push('Add a title: the question in one line.')
  for (const name of BRIEF_SECTIONS)
    if (!brief.sections.get(name)?.trim()) problems.push(`Fill in ## ${name}.`)
  const findings = brief.sections.get('Findings')?.trim()
  if (findings) {
    const items = findingItems(findings)
    if (!items.length) problems.push('List the findings as items, one per finding.')
    for (const item of items)
      if (!SOURCE.test(item))
        problems.push(`Say where this finding comes from, after "Source:": ${item}`)
  }
  return problems
}
