// What the written text of a plan needs from its review now (#527). Apart from the command, because
// the guard of a headless step reads it too.
import { existsSync, readFileSync } from 'node:fs'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { readRun } from '../state/store.js'
import { initiativePath, specPath } from '../workspace/paths.js'
import { approvalHash } from './approval.js'
import { type PlanStanding, planStanding } from './review-gate.js'

export interface PlanContext {
  root: string
  store: string
  run: RunState
}

/** The path of the written plan in its repository, for the two kinds that are reviewed. */
export const planFile = (root: string, { kind, slug }: Pick<RunState, 'kind' | 'slug'>) =>
  kind === 'initiative' ? initiativePath(root, slug) : specPath(root, slug)

function writtenText({ root, store, run }: PlanContext) {
  const path = planFile(root, run)
  const text = existsSync(path) ? readFileSync(path, 'utf8') : null
  const last = readRun(store, run.id)
    .filter((event) => event.type === 'plan.checked')
    .at(-1)
  const { approvalHash: checked, proposed } = last?.type === 'plan.checked' ? last : {}
  return text === null ? null : { text, hash: approvalHash(text), checked, proposed }
}

/** What a plan proposes now, with the questions that it or its review has for the person (#546). */
export function proposedText(context: PlanContext): { text: string; hash: string } | null {
  const written = writtenText(context)
  return written?.proposed ? { text: written.text, hash: written.hash } : null
}

/** The text that waits for the approval, or null when its file changed after its check. */
export function readyText(context: PlanContext): string | null {
  const written = writtenText(context)
  return written && written.checked === written.hash ? written.text : null
}

/** The text that wl plan check let through last, or why there is none. */
export function checkedText(context: PlanContext): { text: string; hash: string } {
  const { slug } = context.run
  const written = writtenText(context)
  if (!written?.checked)
    throw new CliError(
      `There is no written plan of ${slug} to review.`,
      EXIT.refused,
      `write it, then run wl plan check ${slug}.`,
    )
  const { text, hash, checked } = written
  if (checked !== hash)
    throw new CliError(
      `The plan of ${slug} has not passed its check as it is now.`,
      EXIT.refused,
      `run wl plan check ${slug}, then review it.`,
    )
  return { text, hash }
}

/**
 * How the review of a plan that nobody approved yet stands. Null without a minimum, or before the
 * check of the plan.
 */
export function standingOf(context: PlanContext): PlanStanding | null {
  const { run } = context
  if (!run.planReviews?.gate || run.specHash) return null
  const written = writtenText(context)
  if (!written) return null
  const standing = planStanding(run.planReviews, written.hash)
  // wl wrote the questions after the check, so that text has none of its own.
  return standing === 'question' || written.hash === written.checked ? standing : null
}
