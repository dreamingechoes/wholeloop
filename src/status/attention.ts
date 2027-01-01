// What a piece of work needs from the person, read from its own record. wl status groups by it, so
// what waits for them comes first however old it is.
import { confirmed, criteriaLeft } from '../confirm/standing.js'
import {
  answerNext,
  duration,
  letThrough,
  standing,
  stopText,
  takenByFactory,
  taskAccepted,
} from '../factory/escalation.js'
import { countedCi } from '../hosts/types.js'
import { forCurrentHead } from '../pr/status.js'
import { rolloutLine, wentBack } from '../rollout/state.js'
import { interruptionLine } from '../run/interruption.js'
import { count } from '../shared/count.js'
import { type RunEvent, unattended } from '../state/events.js'
import { unownedLock } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'

/** In the order the person reads them. */
export const GROUPS = {
  waiting: 'Waiting for your answer or decision',
  stopped: 'Stopped by a refusal, a limit or an error',
  working: 'Working now',
  review: 'Ready for you to review',
  other: 'Everything else',
} as const
export type Group = keyof typeof GROUPS

export interface Attention {
  group: Group
  /** When it got there. For work outside a headless turn, its last recorded change. */
  since: string
  /** What to say instead of the description of its phase. */
  text?: string
  /** The same in parts, for a stop that the person can do something about. */
  stop?: {
    /** The text without what to do next. */
    says: string
    /** All of what was asked or went wrong, however long. */
    message: string
    next: string
  }
  /** What its headless turns took. Tokens are null when no client recorded them. */
  spent?: { turns: number; seconds: number; tokens: number | null }
}

/** Its number can be read, and what to do with the change is then the person's decision. */
const readingDue = ({ checkpoints, learned, phase }: Shown) =>
  !learned && !['missing', 'dropped', 'closed'].includes(phase) && checkpoints?.next?.ready
    ? checkpoints.next.due
    : undefined

type Shown = Omit<RunState, 'phase'> & { phase: string; replaced?: true; decisionDue?: true }
const OVER = ['missing', 'done', 'dropped', 'closed', 'released', 'learned']
const LINE = 120
/** What a run waits for when the problem is not in its task (#549). */
const WAITS = {
  base: 'its base to pass its checks',
  'sign-in': 'a sign-in',
  limit: 'the limit of an account to end',
  service: 'a service to answer',
} as const
const STOPS = ['headless.stopped', 'factory.stopped'] as const

/** One line of what can be a long message, and whether something was left out. */
export function oneLine(text: string, limit = LINE): { line: string; cut: boolean } {
  const line = text.trim().replace(/\s+/g, ' ')
  return line.length > limit
    ? { line: `${line.slice(0, limit - 1).trimEnd()}…`, cut: true }
    : { line, cut: false }
}

/** The question itself. Clients say first what they did, so the start of a long message is not it. */
export function askedLine(text: string): { line: string; cut: boolean } {
  const whole = oneLine(text)
  const question =
    whole.cut &&
    text
      .split('\n')
      .filter((line) => line.includes('?'))
      .at(-1)
  return question ? { ...oneLine(question.replace(/^[\s>*#-]+|[\s*]+$/g, '')), cut: true } : whole
}

function spentIn(run: Pick<RunState, 'headless'>): Attention['spent'] {
  const turns = run.headless?.turns ?? []
  if (!turns.length) return undefined
  const known = turns.flatMap(({ tokens }) => tokens ?? [])
  return {
    turns: turns.length,
    seconds: turns.reduce((sum, turn) => sum + turn.seconds, 0),
    tokens: known.length ? known.reduce((sum, tokens) => sum + tokens, 0) : null,
  }
}

const NAMES = { limit: 'a limit', timeout: 'its time limit', client: 'an error of its client' }

function standingOf(run: Shown, log: () => RunEvent[]): Omit<Attention, 'spent'> {
  const other = { group: 'other', since: run.updatedAt } as const
  if (run.decisionDue) return { ...other, group: 'waiting' }
  if (run.replaced) return other
  const due = readingDue(run)
  if (due) return { group: 'waiting', since: due }
  if (OVER.includes(run.phase)) return other
  const { rollout } = run
  const moved = rollout && (wentBack(rollout)?.at ?? rollout.held?.at)
  if (moved) return { group: 'waiting', since: moved, text: rolloutLine(run) ?? '' }
  const headless = run.headless
  const merged = run.policyMerge
  if (merged?.commit) {
    const broke = merged.pipeline === 'failed' && !merged.over
    return {
      ...other,
      since: merged.checkedAt ?? merged.mergedAt ?? run.updatedAt,
      ...(broke ? { group: 'stopped' as const } : {}),
    }
  }
  if (headless?.lock) {
    const next = unownedLock(headless.lock)
    const says = 'run with a lock that shows no owner'
    return {
      group: 'stopped',
      since: headless.started,
      text: `${says}: ${next.replace(/\.$/, '')}`,
      stop: { says, message: says, next },
    }
  }
  if (headless?.interrupted) {
    const text = interruptionLine(headless.interrupted, run.slug)
    return {
      group: 'stopped',
      since: headless.interrupted.at,
      text,
      stop: { says: text, message: text, next: `wl run ${run.slug}` },
    }
  }
  const alone = headless || run.factoryStop
  const events = alone ? log() : []
  const state = alone ? standing(run as RunState, events) : null
  if (state?.running) {
    const turn = headless?.current
    const followUp = run.hostFeedback ? `follow-up ${run.followUps ?? 1} of the pull request, ` : ''
    return {
      group: 'working',
      since: turn?.at ?? headless?.started ?? run.updatedAt,
      text: `${followUp}${turn ? (turn.angles ? `review from ${turn.angles} ${turn.angles === 1 ? 'angle' : 'angles'} in progress` : `${turn.reserves ? 'reserved checks' : `${turn.review ? 'review' : turn.step} turn`} in progress`) : 'between two turns'}`,
    }
  }
  const stoppedAt = Math.max(
    ...STOPS.map((type) => events.map((event) => event.type).lastIndexOf(type)),
  )
  // Work that the person went on with by hand is no longer where it stopped.
  const by = ({ type }: RunEvent) =>
    !unattended(type) &&
    !(type === 'criterion.confirmed' && state?.stop?.criteria) &&
    !(type === 'task.accepted' && state?.stop?.task)
  if (state?.stop && !events.slice(stoppedAt + 1).some(by)) {
    const { answer } = state
    // With several criteria to look at, only those that are left still wait.
    const left = state.stop.criteria?.filter(({ criterion }) => !confirmed(run, criterion))
    const stop = { ...state.stop, ...(left?.length ? criteriaLeft(run.slug, left) : {}) }
    const since = events[stoppedAt]?.at ?? run.updatedAt
    if (answer)
      return { ...other, since, text: 'answered, goes on at the next pass of wl factory --watch' }
    if (
      (state.stop.criteria && letThrough(run as RunState, state)) ||
      taskAccepted(run as RunState, state.stop)
    )
      return {
        ...other,
        since,
        text: takenByFactory(run)
          ? 'confirmed, goes on at the next pass of wl factory --watch'
          : `confirmed. Next: wl run ${run.slug}`,
      }
    if (state.stop.resumes)
      return {
        ...other,
        since,
        text: `waits for ${state.stop.project ? WAITS[state.stop.project.kind] : state.stop.updated ? 'the wl that was installed' : 'the allowance of a day'}, from ${state.stop.resumes}. ${takenByFactory(run) ? 'It goes on at the next pass of wl factory --watch' : `Next: wl run ${run.slug}`}`,
      }
    // wl answer takes only what the factory took.
    const next = takenByFactory(run) ? answerNext(run.slug, stop.next) : stop.next
    // The criteria are what the person decides, so none of them is cut.
    if (stop.proposal)
      return {
        group: 'waiting',
        since,
        text: [...stop.message.split('\n'), `Next: ${next}`].join('\n    '),
        stop: { says: oneLine(stop.message).line, message: stop.message, next },
      }
    const message = stopText(run as RunState, stop)
    const asked = askedLine(message)
    const why =
      stop.reason === 'person' || stop.reason === 'refused' || stop.reason === 'endpoint'
        ? ''
        : `stopped by ${NAMES[stop.reason]}: `
    const says = `${why}${asked.line}`
    return {
      group: stop.reason === 'person' ? 'waiting' : 'stopped',
      since,
      stop: { says, message, next },
      text: `${says}${asked.cut ? ` In full: wl log ${run.slug}.` : ''} Next: ${next}`,
    }
  }
  if (run.phase === 'blocked') return { ...other, group: 'stopped' }
  const seen = run.phase === 'in review' && forCurrentHead(run as RunState)
  // Nobody can review what its own checks have not finished with.
  if (seen && ['failed', 'pending'].includes(countedCi(seen.checks))) return other
  if (run.phase === 'in review' || (run.phase === 'committed' && headless?.stop && !run.pr))
    return { ...other, group: 'review' }
  return other
}

/**
 * What this work needs, since when, and what it has cost. Its events are only asked for when it had a
 * turn without a person and is not over.
 */
export function attentionOf(run: Shown, events: () => RunEvent[]): Attention {
  const spent = spentIn(run)
  return { ...standingOf(run, events), ...(spent ? { spent } : {}) }
}

const spentText = ({ turns, seconds, tokens }: NonNullable<Attention['spent']>) =>
  `${duration(seconds)}${tokens === null ? '' : ` and ${count(tokens)} output tokens`} in ${turns} ${turns === 1 ? 'turn' : 'turns'}`

/** What the turns without a person have used, or null when there was none. */
export function spentLine(run: Pick<RunState, 'headless'>): string | null {
  const spent = spentIn(run)
  return spent ? spentText(spent) : null
}

/** How long it has been there and what it spent, for the end of its line. */
export function attentionNotes({ since, spent }: Attention, now: number): string[] {
  const waited = Math.max(0, Math.round((now - Date.parse(since)) / 1000))
  return [`for ${duration(waited)}`, ...(spent ? [spentText(spent)] : [])]
}
