// The card of a task follows its run on the team's own board (#547). What to send comes from the
// record each time and never from a list of pending moves, so a failure is retried with the latest
// state alone. Nothing here can stop the work: a board is only a view of it.
import { createHash } from 'node:crypto'
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import type { cardMove } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { resolveBindings } from '../integrations/bindings.js'
import { type Policy, policySummary } from '../policy/policy.js'
import { countsFrom, holdsBack, record as keep, lastSeen } from '../seen/record.js'
import { seeCard } from '../seen/task.js'
import type { Io } from '../shared/io.js'
import { runCommand } from '../shared/process.js'
import { oneLine } from '../shared/text.js'
import type { RunEvent } from '../state/events.js'
import { RunLogs } from '../state/kept-runs.js'
import type { RunState } from '../state/run-state.js'
import { isSound, listRuns, readableRuns } from '../state/runs.js'
import { appendEvent, readUserConfig, takeRepositoryTask } from '../state/store.js'
import { isFor, onTracker } from './claims.js'
import { dayResumes, letThrough, standing } from './escalation.js'
import { lastLook } from './last-look.js'
import { type CardState, parseStates } from './order.js'

type CardMove = Value<typeof cardMove>
type Board = {
  source: string
  names: Partial<Record<CardState, string>>
  since: number
  /** The policy that lets the cards move. */
  policy: string
}
interface Where {
  root: string
  store: string
  io: Io
  notes: string[]
  /** A person runs the step by hand, without a factory. */
  byHand?: true
}

/** The command says with this code that the card is no longer where wl left it. */
const ELSEWHERE = 3
const ENDED: readonly CardState[] = ['done', 'returned']

/**
 * The command that moves a card and what identifies it, or null. A grant keeps that identity, so
 * another command does not run until it is granted.
 */
export function moveBinding(root: string, store: string) {
  const found = resolveBindings(root, store).find(
    ({ point, channel }) => point === 'tasks.move' && channel === 'command',
  )
  return found
    ? {
        source: found.source,
        fingerprint: createHash('sha256').update(found.source).digest('hex'),
      }
    : null
}

/** The names that the team gave to the states. One without a name moves nothing. */
export function cardNames(root: string, store: string) {
  const value = [readConfig(root), readUserConfig(store)]
    .map((layer) => settingIn(layer, 'queue-states'))
    .find((found) => found !== undefined)
  return parseStates(String(value ?? SETTINGS['queue-states'].default)) ?? {}
}

/** Why the cards stay where they are although the policy allows moving them, or null. */
export function moveProblem({ move }: Pick<Policy, 'move'>, root: string, store: string) {
  if (!move) return null
  const binding = moveBinding(root, store)
  if (binding?.fingerprint !== move)
    return 'No card moves: the command of tasks.move changed after the grant. Review it and grant the policy again.'
  return Object.keys(cardNames(root, store)).length
    ? null
    : 'No card moves: no state has a name. Set them with wl config set queue-states "taken=In progress,review=In review".'
}

/** Where the work of a run is, for somebody who only sees the board. */
function cardState(run: RunState, events: RunEvent[], now: number): CardState {
  if (run.merge || run.policyMerge?.commit || run.prObservation?.state === 'MERGED') return 'done'
  if (run.phase === 'dropped' || run.phase === 'closed' || run.ended) return 'returned'
  if (run.pr) return 'review'
  const state = standing(run, events)
  const { stop, running, answer } = state
  if (running || answer || letThrough(run, state) || dayResumes(run, now)) return 'taken'
  // The allowance of a day comes back by itself. Everything else, also the end of a policy before
  // the pull request, goes on only with the person.
  if (stop) return stop.resumes ? 'taken' : 'waiting'
  return run.headless?.stop ? 'waiting' : 'taken'
}

function boardOf({ root, store, io, notes }: Where): Board | null {
  const { active, policy } = policySummary(store, root, io.clock?.now())
  if (!active || !policy?.move) return null
  const problem = moveProblem(policy, root, store)
  const binding = moveBinding(root, store)
  if (problem || !binding) {
    if (problem) notes.push(problem)
    return null
  }
  return {
    source: binding.source,
    names: cardNames(root, store),
    since: Date.parse(policy.grantedAt),
    policy: policy.id,
  }
}

/** How a tracker shows a card is read with the command that the person granted for it. */
const readerOf = ({ root, store, io }: Where) => ({
  ...{ root, store, env: io.env },
  grant: policySummary(store, root, io.clock?.now()).policy ?? {},
})

interface Due {
  run: RunState & { tracker: NonNullable<RunState['tracker']> }
  state: CardState
  name: string
  /** The last name that wl gave to the card, in any run of its item. */
  from: string
}

/** The cards that are not where the record says. A dropped item can be taken again by another run. */
function dueCards({ root, store, io }: Where, board: Board): Due[] {
  const events = new RunLogs(store)
  const all = listRuns(store, { repo: root, events }).filter(onTracker)
  const followed = new Set(all.flatMap(({ requeuedFrom }) => requeuedFrom?.run ?? []))
  const now = io.clock?.now() ?? Date.now()
  const since = countsFrom(store, root)
  return all.flatMap((run) => {
    if (followed.has(run.id) || holdsBack(run, ['card'], since)) return []
    const state = cardState(run, events.get(run.id), now)
    const name = board.names[state]
    const last = run.card
    if (!name || (last?.name === name && ['moved', 'left'].includes(last.outcome))) return []
    const moves = all
      .filter((other) => isFor(run.tracker, other))
      .flatMap(({ id }) => events.get(id))
      .filter((event) => event.type === 'factory.moved')
      .filter(({ card }) => card.outcome === 'moved')
      .sort((a, b) => a.at.localeCompare(b.at))
    const from = moves.at(-1)?.card.name ?? ''
    // Work that ended before the grant is not news for the board.
    const old = ENDED.includes(state) && Date.parse(run.updatedAt) < board.since
    return old && !from && !last ? [] : [{ run, state, name, from }]
  })
}

async function moveOne(where: Where, board: Board, id: string) {
  const { root, store, io, notes } = where
  // Two turns can end at once, and the person can drive a run beside the watch.
  const release = takeRepositoryTask(store, root, `card ${id}`)
  if (!release) return
  try {
    // Another process can have moved it since the list was made.
    const due = dueCards(where, board).find(({ run }) => run.id === id)
    if (!due) return
    const { run, state, name, from } = due
    const record = (outcome: CardMove['outcome'], detail = '') =>
      appendEvent(store, id, root, {
        type: 'factory.moved',
        card: { state, name, outcome, ...(detail ? { detail } : {}) },
      })
    const of = { root, store, run: id }
    // The answer of the last time was lost, so the card can be there already.
    const lost = run.card?.name === name && ['attempted', 'failed'].includes(run.card.outcome)
    if (lost) {
      const found = await seeCard(readerOf(where), run.tracker, name, true)
      if (found.result === 'seen') {
        record('moved')
        keep(of, found)
        return
      }
    }
    // It goes on when the factory does, so nobody has to hear of it.
    if (lastLook(where, { id: board.policy }, 'card')) return
    // The command can have moved it when wl dies here, and it finds the card in its new place then.
    record('attempted')
    const result = await runCommand(board.source, {
      cwd: root,
      timeoutMs: 30_000,
      captureStdout: true,
      env: {
        ...io.env,
        WHOLELOOP_TASK_ID: run.tracker.id,
        WHOLELOOP_TASK_URL: run.tracker.url,
        WHOLELOOP_TASK_STATE: state,
        WHOLELOOP_TASK_TO: name,
        WHOLELOOP_TASK_FROM: from,
      },
    })
    const said = (text = '') => oneLine(text.trim().split('\n').at(-1) ?? '', 200)
    if (result.exitCode === 0) {
      record('moved')
      // A pass reads each card once, so this one is looked at in the next.
      keep(
        of,
        lost
          ? {
              ...{ action: 'card', asked: name, result: 'not known' },
              reason: 'it is looked at in the next pass',
            }
          : await seeCard(readerOf(where), run.tracker, name, false),
      )
      return
    }
    if (result.exitCode === ELSEWHERE) return record('left', said(result.stdout))
    record(
      'failed',
      result.timedOut ? 'the command took more than 30 seconds' : said(result.output),
    )
    notes.push(`${run.slug}: its card did not move to ${name}. The next pass tries again.`)
  } finally {
    release()
  }
}

/** Looks once more at each card that was not where wl had just put it. */
async function settleCards(where: Where) {
  const { root, store } = where
  for (const { id, card } of readableRuns(store, root).filter(isSound).filter(onTracker)) {
    if (card?.outcome !== 'moved') continue
    const release = takeRepositoryTask(store, root, `card ${id}`)
    if (!release) continue
    try {
      const run = readableRuns(store, root)
        .filter(isSound)
        .filter(onTracker)
        .find((one) => one.id === id)
      if (run?.card && lastSeen(run, 'card')?.result === 'not known')
        keep(
          { root, store, run: id },
          await seeCard(readerOf(where), run.tracker, run.card.name, true),
        )
    } finally {
      release()
    }
  }
}

/** Bring the cards up to date: that of one run after a step, or all of them on each pass. */
export async function moveCards(where: Where, slug?: string): Promise<void> {
  try {
    const board = boardOf(where)
    if (!board) return
    if (!slug) await settleCards(where)
    for (const { run } of dueCards(where, board))
      if (!slug || run.slug === slug) await moveOne(where, board, run.id)
  } catch {
    where.notes.push('The cards of the board could not be moved. The next pass tries again.')
  }
}

/** What a person reads of a card that is not where wl wanted it. */
export function cardLine({ name, outcome, detail }: CardMove): string | null {
  const why = detail ? `: ${detail}` : ''
  if (outcome === 'moved') return `Card: ${name}.`
  if (outcome === 'left')
    return `Card: somebody moved it, so wl leaves it there and does not move it to ${name}${why}.`
  return `Card: not in ${name} yet${why}. The next pass tries again.`
}
