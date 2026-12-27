// A researched question's brief (#254): four fixed sections, and findings that say where they come
// from. Pure, so wl discover finish and the tests agree on what a finished brief is.
import { evidenceItems } from '../frame/problem.js'
import { parseSpec } from '../plan/spec.js'

export const BRIEF_SECTIONS = ['Question', 'Answer', 'Findings', 'Unknowns'] as const

/** The same rule as a frame's evidence: a finding names its source after "Source:" (#242). */
const SOURCE = /\bsource:\s*\S/i

interface Brief {
  title: string
  sections: Map<string, string>
}

/** The title and the sections of a brief. It does not say whether it is complete. */
export function parseBrief(text: string): Brief {
  const { title, sections } = parseSpec(text)
  return { title, sections }
}

/** The findings, one per list item, with their continuation lines folded in. */
const findingItems = evidenceItems

const oneLine = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

export interface BriefParts {
  question: string
  answer: string
  findings: string[]
  unknowns: string
}

/** What later steps carry from a brief. A check compares these words, so all of them read the same. */
export function briefParts(text: string): BriefParts {
  const { sections } = parseBrief(text)
  return {
    question: oneLine(sections.get('Question')),
    answer: oneLine(sections.get('Answer')),
    // Already one line each. Spaces inside one can be part of what it quotes, so they stay.
    findings: findingItems(sections.get('Findings') ?? ''),
    unknowns: oneLine(sections.get('Unknowns')),
  }
}

/** How much a brief found and left open. "None known." leaves nothing, and prose is one thing. */
export function briefCounts(text: string): { findings: number; unknowns: number } {
  const { sections } = parseBrief(text)
  const open = (sections.get('Unknowns') ?? '').trim()
  return {
    findings: findingItems(sections.get('Findings') ?? '').length,
    unknowns: /^(?:[-*]\s+)?none\b/i.test(open) ? 0 : findingItems(open).length || 1,
  }
}

const counted = (number: number, one: string) => `${number} ${number === 1 ? one : `${one}s`}`

/** How much a brief has, in a few words. */
export const countsText = ({ findings, unknowns }: { findings: number; unknowns: number }) =>
  `${counted(findings, 'finding')}, ${counted(unknowns, 'unknown')}`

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
