// An attempt of a goal, measured before its commit (#605). The files that were checked and the commit
// that they started from are read in the same way, minutes apart, on this machine.
import { execFileSync } from 'node:child_process'
import { buildBase } from '../build/changes.js'
import type { RunContext } from '../build/context.js'
import { commitTree, workingTree } from '../build/tree.js'
import { sha256 } from '../install/files.js'
import { CliError, formatError } from '../shared/errors.js'
import { currentBranch, headCommit, kept, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { program } from '../shared/program.js'
import { andList } from '../shared/text.js'
import {
  type GoalMeasured,
  type GoalState,
  type GoalTerms,
  type GoalUnmeasured,
  listGoals,
} from '../state/goals.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { attemptsOf } from './attempts.js'
import { gainOf } from './gain.js'
import { readCommit } from './measure.js'
import { changedFiles, measureFiles, sharedReading } from './measure-files.js'
import { amountOf, pairText, unread } from './standing.js'
import { editedGoal } from './written.js'

/** How long the number of the start stays good for another try of the same build. */
const FRESH_MS = 60 * 60 * 1000

/** The goal that a run is an attempt of, or undefined. */
export const goalOfRun = (store: string, run: RunState): GoalState | undefined =>
  run.goalOf && listGoals(store, run.repo).find(({ id }) => id === run.goalOf?.run)

/** The checked files as a commit that no branch has. Git removes it later by itself. */
function looseCommit(root: string, tree: string, parent: string): string {
  // It needs an author, and it is not the person's work.
  const who = { NAME: 'wl', EMAIL: 'wl@localhost' }
  const env = { ...process.env }
  for (const [part, value] of Object.entries(who))
    for (const role of ['AUTHOR', 'COMMITTER']) env[`GIT_${role}_${part}`] = value
  return execFileSync(program('git'), kept('commit-tree', tree, '-p', parent), {
    ...{ cwd: root, env, input: 'Files of an attempt, only to measure them\n', encoding: 'utf8' },
  }).trim()
}

const messageOf = (error: unknown) =>
  error instanceof CliError
    ? formatError(error)
    : ((error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '')

type Measured = { measured: GoalMeasured } | { unmeasured: GoalUnmeasured }

/** What the change did to the measure, which is nobody's to decide but the person's. */
export function touchedMeasure(
  { root, store, run, work }: RunContext,
  goal: GoalState,
  terms: GoalTerms,
  { tree, now }: { tree: string; now: number },
): { paths: string[]; ids: string[] } | null {
  const [before, after] = [buildBase(work, run), tree].map((at) => [
    ...measureFiles(root, at, terms),
    ...sharedReading(root, at, terms),
  ])
  const allowed = new Set(run.goalAllowed)
  const edited = editedGoal({ root, store }, goal, now)
  const changed = [
    ...changedFiles(before ?? [], after ?? []),
    ...(edited ? [{ path: `goal.md (${andList(edited.parts)})`, id: sha256(edited.text) }] : []),
  ].map(({ path, id }) => ({ path, id: `${path}@${id}` }))
  const left = changed.filter(({ id }) => !allowed.has(id))
  return left.length
    ? { paths: left.map(({ path }) => path), ids: changed.map(({ id }) => id) }
    : null
}

/**
 * What the change does to the number, or why nobody knows. Null when there is nothing to measure
 * before the release. An attempt that edits how the number is read is not measured.
 */
export async function measureAttempt(
  context: RunContext,
  goal: GoalState,
  tree: string,
  io: Io,
): Promise<Measured | null> {
  const { root, run, work } = context
  const { agreed } = goal
  if (!agreed || !run.goalOf) return null
  const { terms, commit: agreedAt } = agreed
  const link = { run: goal.id, slug: goal.slug }
  const touched = touchedMeasure(context, goal, terms, {
    tree,
    now: io.clock?.now() ?? Date.now(),
  })
  if (touched)
    return {
      unmeasured: { goal: link, kind: 'measure changed', detail: andList(touched.paths) },
    }
  // What people do with a change is only known once they have it.
  if (terms.read !== 'on each commit') return null
  const start = buildBase(work, run)
  const options = { io, baseline: goal.readings[0], agreedAt }
  try {
    const last = run.lastCheck?.goal?.before
    const known = last?.commit === start && Date.now() - Date.parse(last.at) < FRESH_MS
    const before = known ? last : await readCommit(root, start, terms, options)
    const { commit: _loose, ...after } = await readCommit(
      root,
      looseCommit(root, tree, start),
      terms,
      options,
    )
    for (const [when, reading] of [
      ['before the change', before],
      ['after the change', after],
    ] as const) {
      const missing = unread(reading)
      if (!missing) continue
      const detail = `${missing.metric} could not be read ${when}: ${missing.detail ?? 'its value cannot be compared with its target'}`
      return { unmeasured: { goal: link, kind: 'failed', detail } }
    }
    if (before.measure.unit !== after.measure.unit) {
      const units = [before, after].map(({ measure }) => measure.unit ?? 'no unit')
      const detail = `${before.measure.metric} was in ${units.join(' before the change and in ')} after it`
      return { unmeasured: { goal: link, kind: 'failed', detail } }
    }
    return {
      measured: { goal: link, ...gainOf(terms, amountOf(before.measure), after), before, after },
    }
  } catch (error) {
    // Nothing is known about the change, whatever failed.
    return { unmeasured: { goal: link, kind: 'failed', detail: messageOf(error) } }
  }
}

/**
 * Ends an attempt that has no tries left and did not help. Its files stay on its branch, where the
 * person can still propose them. Running it again after an interruption changes nothing.
 */
export function settleAttempt(
  { root, store, run, work }: RunContext,
  goal: GoalState,
): string | null {
  const [attempt] = attemptsOf(goal, [run])
  if (attempt?.result !== 'none' || !run.lastCheck?.goal) return null
  if (run.phase === 'dropped' || run.phase === 'closed' || run.commit || run.pr || !run.branch)
    return null
  const numbers = pairText(attempt.before, attempt.after)
  const reason = `${attempt.text}${numbers ? `, ${numbers}` : ''}`
  if (currentBranch(work) === run.branch) {
    const tree = workingTree(work)
    if (tree !== treeOf(work, headCommit(work)))
      commitTree(
        work,
        tree,
        `${run.workType}: ${run.slug.replaceAll('-', ' ')}\n\nTried for the goal ${goal.slug}, and ${reason}.\n`,
      )
  }
  appendEvent(store, run.id, root, { type: 'run.dropped', reason })
  return reason
}
