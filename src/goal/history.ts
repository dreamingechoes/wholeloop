// The attempts of a goal read from the store, with what an interruption left to record (#605).
import { parseSpec } from '../plan/spec.js'
import { oneLine } from '../shared/text.js'
import type { GoalAttempt, GoalState } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'
import { settleAttempt } from './attempt.js'
import { attemptsOf, releasedReading } from './attempts.js'

const TITLE = 160

export interface History {
  goal: GoalState
  attempts: GoalAttempt[]
  runs: RunState[]
}

/** The attempts of a goal with their titles, after ending the one that an interruption left open. */
export function historyOf(store: string, root: string, goal: GoalState): History {
  const mine = () => listRuns(store, { repo: root }).filter(({ goalOf }) => goalOf?.run === goal.id)
  const before = mine()
  const settled = before.filter((run) => {
    const work = run.worktree ? checkoutPath(root, run.worktree) : root
    return settleAttempt({ root, store, run, work }, goal) !== null
  })
  const runs = settled.length ? mine() : before
  const titleOf = ({ id, slug }: RunState) =>
    oneLine(parseSpec(readRunFile(store, id, 'spec.md') ?? '').title || slug, TITLE)
  return { goal, runs, attempts: attemptsOf(goal, runs, titleOf) }
}

/** Adds the number of each release to its goal, once. Returns whether there was any. */
export function gatherReleases(store: string, root: string, { goal, runs }: History): boolean {
  if (goal.agreed?.terms.read !== 'after each release' || !goal.since) return false
  let found = false
  for (const run of runs) {
    // The number of an earlier agreement measured something else.
    if (goal.read.includes(run.id) || (run.goalOf?.at ?? '') < goal.since) continue
    const reading = releasedReading(goal, run)
    if (!run.merge || !reading) continue
    appendEvent(store, goal.id, root, { type: 'goal.read', reading, attempt: run.id })
    found = true
  }
  return found
}
