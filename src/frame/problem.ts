// The framed problem's document (#242): five fixed sections, and evidence that says where it
// comes from. Pure, so wl frame decide and the tests agree on what a decidable frame is.
import { parseSpec } from '../plan/spec.js'

export const PROBLEM_SECTIONS = [
  'Problem',
  'Owner',
  'Evidence',
  'Unknowns',
  'Success measure',
] as const

/** An evidence item names its source after "Source:", so a reader can check it (#242). */
const SOURCE = /\bsource:\s*\S/i

interface Problem {
  title: string
  sections: Map<string, string>
}

/** The title and the sections of a frame. It does not say whether it can be decided. */
export function parseProblem(text: string): Problem {
  const { title, sections } = parseSpec(text)
  return { title, sections }
}

/** The evidence items: each list item, with its continuation lines folded in. */
export function evidenceItems(section: string): string[] {
  const items: string[] = []
  for (const line of section.split('\n')) {
    if (/^\s*[-*]\s+/.test(line)) items.push(line.replace(/^\s*[-*]\s+/, '').trim())
    else if (line.trim() && items.length) items[items.length - 1] += ` ${line.trim()}`
  }
  return items
}

/** What keeps a frame from being decided, one line each; empty when it can be. */
export function problemProblems(problem: Problem): string[] {
  const problems: string[] = []
  if (!problem.title) problems.push('Add a title: one line saying what is wrong.')
  for (const name of PROBLEM_SECTIONS)
    if (!problem.sections.get(name)?.trim()) problems.push(`Fill in ## ${name}.`)
  const evidence = problem.sections.get('Evidence')?.trim()
  if (evidence) {
    const items = evidenceItems(evidence)
    if (!items.length) problems.push('List the evidence as items, one per finding.')
    for (const item of items)
      if (!SOURCE.test(item))
        problems.push(`Say where this evidence comes from, after "Source:": ${item}`)
  }
  return problems
}
