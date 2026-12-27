// Queries over all runs in the store, used by commands that look a run up by repository and slug.
import { CliError, EXIT } from '../shared/errors.js'
import { didYouMean } from '../shared/suggest.js'
import type { RunEvent } from './events.js'
import { findGoal, type GoalState, readGoalState } from './goals.js'
import { type KeptRun, knownRun, type RunLogs } from './kept-runs.js'
import { projectRun } from './project.js'
import { movedPath, readMoves } from './repositories.js'
import type { RunState } from './run-state.js'
import { type InvalidEvent, listRunIds, readRun } from './store.js'

/** The state of one run, with the path its repository has now. */
export function readRunState(
  store: string,
  events: readonly RunEvent[],
  moves = readMoves(store),
): RunState | null {
  return moved(moves, projectRun(events), events[0]?.at)
}

/** What is kept has the path of its events, because a repository can move without a new event. */
const moved = (moves: ReturnType<typeof readMoves>, state: RunState | null, at?: string) =>
  state && at && moves.length ? { ...state, repo: movedPath(moves, state.repo, at) } : state

/**
 * Every run of the store, or of one repository, also from the paths it had before. It looks at each
 * one, so ask once and keep the answer. A record that cannot be read stops it, unless the caller
 * asks to be told.
 */
export function listRuns(
  store: string,
  filter: {
    repo?: string
    invalidEvents?: InvalidEvent[]
    /** Receives the events that had to be read, for a caller that needs both. */
    events?: RunLogs
    /** With it, a record that cannot be read is named there and the others go on. */
    unreadable?: { run: string; problem: string }[]
    /** Filled with the goals of the same repositories, which are not runs (#604). */
    goals?: GoalState[]
  } = {},
): RunState[] {
  const runs: RunState[] = []
  const moves = readMoves(store)
  for (const id of listRunIds(store)) {
    let known: KeptRun
    try {
      known = knownRun(store, id, (events) => filter.events?.set(id, events))
    } catch (error) {
      if (!filter.unreadable) throw error
      const problem = error instanceof Error ? error.message : String(error)
      filter.unreadable.push({ run: id, problem })
      continue
    }
    const { first, invalid } = known
    filter.invalidEvents?.push(...invalid.map((line) => ({ run: id, line })))
    if (first?.type === 'goal.started') {
      const goal = filter.goals && readGoalState(store, readRun(store, id), moves)
      if (goal && (!filter.repo || goal.repo === filter.repo)) filter.goals?.push(goal)
      continue
    }
    const state = moved(moves, known.state, first?.at)
    if (!state) filter.unreadable?.push({ run: id, problem: 'Its first event cannot be read.' })
    if (!state || (filter.repo && state.repo !== filter.repo)) continue
    runs.push(state)
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The most recent run for a slug in a repository, or null. */
export function findRun(store: string, repo: string, slug: string): RunState | null {
  return listRuns(store, { repo }).find((run) => run.slug === slug) ?? null
}

/** Refuses a goal where a command needs work, before it says that there is no such name. */
export function refuseGoal(store: string, repo: string, slug: string): void {
  if (findGoal(store, repo, slug))
    throw new CliError(
      `${slug} is a goal, not a change.`,
      EXIT.refused,
      `wl goal ${slug} shows where it is.`,
    )
}

/** Refuses a slug that has no such work here, with the one that the person can have meant. */
export function noRunNamed(
  slug: string,
  { what, next, among }: { what: string; next: string; among: readonly { slug: string }[] },
): CliError {
  const meant = didYouMean(
    slug,
    among.map((run) => run.slug),
  )
  return new CliError(
    [`No ${what.replace('*', `named ${slug} here`)}.`, meant].filter(Boolean).join(' '),
    EXIT.refused,
    meant ? 'run it again with the right name. wl status shows them all.' : next,
  )
}

/**
 * The most recent base check recorded for a repository, from any run, optionally only for one
 * tree. Reading every run is fine at the scale of one person's work; an index can come later.
 */
export function latestBaseline(
  store: string,
  repo: string,
  tree?: string,
): NonNullable<RunState['baseline']> | null {
  let latest: RunState['baseline'] = null
  for (const run of listRuns(store, { repo }))
    if (run.baseline && (!tree || run.baseline.tree === tree))
      if (!latest || run.baseline.at > latest.at) latest = run.baseline
  return latest
}
