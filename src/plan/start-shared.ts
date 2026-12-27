// What every plan starts with, whether it is of a change or of an initiative: its own folder, the template
// next to it, the problem or the brief that it comes from, and what it may cost.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type BriefOrigin, finishedBrief } from '../discover/from-brief.js'
import { type FramedProblem, goProblem } from '../frame/plan-from.js'
import { count } from '../shared/count.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { findRun, listRuns } from '../state/runs.js'
import { writeRunFile } from '../state/store.js'
import { TEMPLATE_FILE } from '../templates/sections.js'
import { writingMedian } from './budget.js'

/** Work has a folder that shows its name is taken. A scope has none, so its run is asked for. */
export function requireFreeSlug(store: string, root: string, slug: string) {
  const scope = findRun(store, root, slug)
  if (scope?.scopeOf && scope.phase !== 'dropped')
    throw new CliError(
      `${slug} is a scope of ${scope.scopeOf.slug}.`,
      EXIT.refused,
      'choose another slug.',
    )
}

/**
 * The template next to the plan, where any client may read it, and in the record, which is what a
 * check reads: an edit of the original, or of this copy, never changes what the plan answers.
 */
export function keepTemplate(store: string, run: string, folder: string, text: string | null) {
  if (text === null) return null
  const file = join(folder, TEMPLATE_FILE)
  writeFileSync(file, text)
  writeRunFile(store, run, TEMPLATE_FILE, text)
  return file
}

/** The run --from names: a finished brief, or a problem decided go (#244, #256). */
export function originRun(store: string, root: string, name: string): RunState {
  return findRun(store, root, name)?.kind === 'question'
    ? finishedBrief(store, root, name)
    : goProblem(store, root, name)
}

/** What plan-start JSON says about the origin; the kind was added with briefs (#256). */
export function fromPayload(framed: FramedProblem | null, brief: BriefOrigin | null) {
  if (framed) return { from: { kind: 'problem' as const, ...framed } }
  return brief ? { from: { kind: 'brief' as const, ...brief } } : {}
}

/**
 * What the plan may cost, and how to see it while it is written. The session cannot know it alone.
 */
export const budgetLine = (budget: number, slug: string) =>
  `Budget: ${count(budget)} output tokens; check with wl plan check ${slug}`

/** What writing the file has cost in this repository's earlier plans of the same kind (#283). */
export const writingCost = (store: string, root: string, kind: 'change' | 'initiative') =>
  writingMedian(listRuns(store, { repo: root }).filter((run) => run.kind === kind))
