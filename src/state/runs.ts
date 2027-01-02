// Queries over all runs in the store, used by commands that look a run up by repository and slug.
import { CliError, EXIT } from '../shared/errors.js'
import { didYouMean } from '../shared/suggest.js'
import type { RunEvent } from './events.js'
import { findGoal, type GoalState, readGoalState } from './goals.js'
import { type KeptRun, knownRun, type RunLogs } from './kept-runs.js'
import { projectRun } from './project.js'
import { movedPath, readMoves } from './repositories.js'
import type { RunState } from './run-state.js'
import { eventsFile, type InvalidEvent, listRunIds, readRun } from './store.js'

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

/** A run whose record cannot be opened, or does not begin as one. */
export interface Unreadable {
  run: string
  problem: string
}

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
    unreadable?: Unreadable[]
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
    filter.invalidEvents?.push(...invalid.map((one) => ({ run: id, ...one })))
    if (first?.type === 'goal.started') {
      const goal = filter.goals && readGoalState(store, readRun(store, id), moves)
      if (goal && (!filter.repo || goal.repo === filter.repo)) filter.goals?.push(goal)
      continue
    }
    const state = moved(moves, known.state, first?.at)
    if (!state) filter.unreadable?.push({ run: id, problem: 'Its first event cannot be read.' })
    if (!state || (filter.repo && state.repo !== filter.repo)) continue
    const damaged = invalid.flatMap(({ line, cut }) => (cut ? [] : [line]))
    runs.push(damaged.length ? { ...state, damaged } : state)
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The most recent run for a slug in a repository, or null. */
export function findRun(store: string, repo: string, slug: string): RunState | null {
  const unreadable: Unreadable[] = []
  const found = listRuns(store, { repo, unreadable }).find((run) => run.slug === slug)
  if (found) return found
  const hidden = unreadable.find(({ run }) => isOfSlug(run, slug))
  // Saying that there is none would let somebody start it again.
  if (hidden)
    throw new CliError(
      `The record of ${slug} cannot be read: ${hidden.problem}`,
      EXIT.refused,
      `look at ${eventsFile(store, hidden.run)}.`,
    )
  return null
}

/** The id of a run is the name of its work and six letters that are drawn by lot. */
export const isOfSlug = (run: string, slug: string) =>
  run.startsWith(`${slug}-`) && /^-[0-9a-z]+$/.test(run.slice(slug.length))

/**
 * The runs of a repository for who works with all of them: one that cannot be opened is left out, and
 * named in `unreadable`, so that it does not stop the others.
 */
export const readableRuns = (store: string, repo: string, unreadable: Unreadable[] = []) =>
  listRuns(store, { repo, unreadable })

/**
 * Refuses a run with lines that cannot be read. What they said is unknown, such as that somebody merged it, so
 * nothing is done with it until a person corrects them.
 */
export function requireSound(store: string, { id, slug, damaged }: RunState): void {
  if (damaged)
    throw new CliError(
      damagedText({ slug, damaged }),
      EXIT.refused,
      `look at ${eventsFile(store, id)}, and correct or remove what is there.`,
    )
}

/** The run with this name, for a command that acts on it. It refuses one that `requireSound` refuses. */
export function soundRun(store: string, repo: string, slug: string): RunState | null {
  const run = findRun(store, repo, slug)
  if (run) requireSound(store, run)
  return run
}

/** Whether all of its record could be read. What acts on many runs leaves the others alone. */
export const isSound = ({ damaged }: RunState) => !damaged

/** What is wrong with the record of a run. */
export const damagedText = ({ slug, damaged = [] }: Pick<RunState, 'slug' | 'damaged'>) =>
  `The record of ${slug} cannot be read at ${damaged.length === 1 ? 'line' : 'lines'} ${damaged.join(', ')}, so nothing is done with it.`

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
