// Reads the number of a goal again when there is something new to read, and records how that ends (#604).
// A person who looks and the factory before it starts more work both do it here (#606).
import { execFileSync } from 'node:child_process'
import { CliError, formatError } from '../shared/errors.js'
import { kept, revision, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { program } from '../shared/program.js'
import { findGoal, type GoalState } from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { gatherReleases, historyOf } from './history.js'
import { branchTip, readCommit } from './measure.js'
import { patienceOf } from './settings.js'
import { endOf, summaryOf, unread } from './standing.js'

/** How long the factory leaves files alone whose number could not be read. */
const AGAIN_MS = 60 * 60 * 1000

/** Whether its number of now can still change what the goal says of itself. */
const looksAgain = ({ phase, ended }: GoalState) => phase === 'open' || ended?.reason === 'met'

/** Whether merging a commit would change something. One that conflicts does. */
function brings(root: string, into: string, commit: string): boolean {
  try {
    const merged = execFileSync(program('git'), kept('merge-tree', '--write-tree', into, commit), {
      ...{ cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    })
    return merged.split('\n')[0] !== treeOf(root, into)
  } catch {
    return true
  }
}

/**
 * The commit that has every attempt so far. Attempts that are only on an integration branch count
 * there, until the default branch has them too, however they were merged.
 */
function goalTip(root: string, runs: readonly RunState[]): string {
  const { commit } = branchTip(root)
  const branch = runs
    .flatMap(({ integrated, merge }) => (merge ? [] : (integrated ?? [])))
    .at(-1)?.branch
  const tip =
    branch &&
    (revision(root, `refs/heads/${branch}`) ?? revision(root, `refs/remotes/origin/${branch}`))
  return tip && brings(root, commit, tip) ? tip : commit
}

/**
 * The goal with its last number, and why it could not be read when that happened. It also records
 * its end.
 */
export async function refreshGoal(
  { root, store }: { root: string; store: string },
  found: GoalState,
  io: Io,
  /** A pass of the factory comes every few minutes, and a failure that stays is not run each time. */
  { often = true } = {},
) {
  const again = () => findGoal(store, root, found.slug) ?? found
  const now = io.clock?.now() ?? Date.now()
  let history = historyOf(store, root, found)
  let problem: string | undefined
  const { agreed } = found
  if (!agreed || !looksAgain(found)) return { history, problem }
  if (gatherReleases(store, root, history)) history = { ...history, goal: again() }
  if (agreed.terms.read === 'on each commit') {
    try {
      const commit = goalTip(root, history.runs)
      const last = found.readings.at(-1)
      const failed = last && unread(last)
      const wait = failed && !often && now - Date.parse(last.at) < AGAIN_MS
      if (last?.commit !== commit || (failed && !wait)) {
        const options = { io, baseline: found.readings[0], agreedAt: agreed.commit }
        appendEvent(store, found.id, root, {
          type: 'goal.read',
          reading: await readCommit(root, commit, agreed.terms, options),
        })
        history = { ...history, goal: again() }
      }
    } catch (error) {
      // The rest is recorded already, and is worth more than a refusal.
      if (!(error instanceof CliError)) throw error
      problem = formatError(error)
    }
  }
  const { goal, attempts } = history
  const reason = goal.ended ? null : endOf(goal, attempts, now, patienceOf(root))
  if (!reason) return { history, problem }
  const number = summaryOf(goal).number ?? { value: null }
  appendEvent(store, goal.id, root, { type: 'goal.ended', reason, number })
  return { history: { ...history, goal: again() }, problem }
}
