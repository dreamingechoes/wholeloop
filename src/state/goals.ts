// Where each goal is, from its own log (#604). A goal is not a change: it has no spec, no build and no
// pull request, so it stays out of the runs, and no command takes one for the other.
import type {
  goalAmount,
  goalAttempt,
  goalEnd,
  goalMeasured,
  goalNumber,
  goalReading,
  goalTerms,
  goalUnmeasured,
} from '../contracts/goal.js'
import type { Value } from '../contracts/schema.js'
import type { ClientSession, Heard, RunEvent } from './events.js'
import { movedPath, readMoves } from './repositories.js'
import { listRunIds, readRun, readRunTypes } from './store.js'

export type GoalTerms = Value<typeof goalTerms>
export type GoalNumber = Value<typeof goalNumber>
export type GoalReading = Value<typeof goalReading>
export type GoalAmount = Value<typeof goalAmount>
export type GoalEnd = Value<typeof goalEnd>
export type GoalMeasured = Value<typeof goalMeasured>
export type GoalUnmeasured = Value<typeof goalUnmeasured>
export type GoalAttempt = Value<typeof goalAttempt>

interface Agreement {
  hash: string
  terms: GoalTerms
  at: string
}

export interface GoalState {
  id: string
  repo: string
  slug: string
  /** What the person asked for, until the document says it better. */
  goal: string
  phase: 'proposed' | 'open' | 'ended'
  /** What the person was last shown. It counts for nothing until they agree. */
  checked?: Agreement & { reading: GoalReading; ready: boolean }
  agreed?: Agreement & {
    heard: Heard
    /** The commit whose files the measure has. Absent in records from before #605. */
    commit?: string
  }
  /**
   * Every reading since this measure was first agreed, the oldest first. An agreement that only moves
   * a limit keeps them, because the numbers still mean the same.
   */
  readings: GoalReading[]
  /** Attempts from here on count for this measure, and from `patience` on for the lack of progress. */
  since: string | null
  /** The attempts whose number is among the readings. */
  read: string[]
  /** What the person wants to try after the attempts that brought nothing. */
  idea?: string
  patience: string | null
  ended?: { reason: GoalEnd; number: GoalAmount; note?: string; at: string }
  lastSession: ClientSession | null
  updatedAt: string
}

function projectGoal(events: readonly RunEvent[]): GoalState | null {
  const [first] = events
  if (first?.type !== 'goal.started') return null
  const state: GoalState = {
    ...{ id: first.run, repo: first.repo, slug: first.slug, goal: first.goal },
    ...{ phase: 'proposed', readings: [], read: [], since: null, patience: null },
    ...{ lastSession: null, updatedAt: first.at },
  }
  for (const event of events) {
    state.updatedAt = event.at
    state.lastSession = event.session ?? null
    switch (event.type) {
      case 'goal.checked': {
        const { hash, terms, reading, ready = false, at } = event
        state.checked = { hash, terms, reading, ready, at }
        break
      }
      case 'goal.agreed': {
        const { hash, terms, reading, same, heard, at } = event
        const { commit } = reading
        state.agreed = { hash, terms, heard, at, ...(commit ? { commit } : {}) }
        state.goal = terms.goal
        state.readings = same ? [...state.readings, reading] : [reading]
        state.since = same ? (state.since ?? at) : at
        state.patience = at
        state.phase = 'open'
        delete state.ended
        delete state.idea
        break
      }
      case 'goal.continued': {
        state.idea = event.idea
        state.patience = event.at
        state.phase = 'open'
        delete state.ended
        break
      }
      case 'goal.read':
        state.readings.push(event.reading)
        if (event.attempt) state.read.push(event.attempt)
        break
      case 'goal.ended': {
        const { reason, number, note, at } = event
        state.phase = 'ended'
        state.ended = { reason, number, ...(note ? { note } : {}), at }
        break
      }
    }
  }
  return state
}

/** The last reading that has a number. One that failed says nothing about where the goal is. */
export const lastNumber = ({ readings }: Pick<GoalState, 'readings'>): GoalReading | undefined =>
  readings.filter(({ measure }) => measure.value !== null).at(-1)

/** The goal of a log, with the path that its repository has now. */
export function readGoalState(
  store: string,
  events: readonly RunEvent[],
  moves = readMoves(store),
): GoalState | null {
  const state = projectGoal(events)
  const at = events[0]?.at
  return state && at && moves.length ? { ...state, repo: movedPath(moves, state.repo, at) } : state
}

const NONE: ReadonlySet<RunEvent['type']> = new Set()

/** Every goal, the one that changed last first. Only the first line of any other log is checked. */
export function listGoals(store: string, repo?: string): GoalState[] {
  const moves = readMoves(store)
  return listRunIds(store)
    .flatMap((id) => {
      if (readRunTypes(store, id, NONE)[0]?.type !== 'goal.started') return []
      const goal = readGoalState(store, readRun(store, id), moves)
      return goal && (!repo || goal.repo === repo) ? [goal] : []
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The goal with this name in this repository, or null. */
export const findGoal = (store: string, repo: string, slug: string): GoalState | null =>
  listGoals(store, repo).find((goal) => goal.slug === slug) ?? null
