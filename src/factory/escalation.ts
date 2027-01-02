// A run that needs the person is parked once and told once. Its log says which stop is current,
// whether the person has heard of it and whether their answer is still waiting to be used.
import { criteriaSettled } from '../confirm/standing.js'
import type { escalation, escalationKind, intakePause } from '../contracts/factory.js'
import type { headlessStop } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { askedWords, isQuestion } from '../run/reply.js'
import { type RunEvent, unattended } from '../state/events.js'
import type { FactoryState } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { readableRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'

export type Escalation = Value<typeof escalation>
type Kind = Value<typeof escalationKind>
type Stop = Value<typeof headlessStop>
type Ended = NonNullable<Escalation['ended']>['how']

export interface Standing {
  /** The stop the run is parked at. Absent while it runs, and once it reached its endpoint. */
  stop?: Stop
  /** Whether this stop was already escalated. */
  told: boolean
  /** An answer the watch has yet to use or refuse. */
  answer?: { id: string; text: string }
  /** Why the last answer to this stop could not be used. */
  refused?: string
  /** A controller started the run and has not recorded a stop. */
  running: boolean
  /** What the person recorded after the stop, such as a review, can let the work go on. */
  reviewed: boolean
  escalations: Omit<Escalation, 'waited'>[]
}

const ENDINGS: Partial<Record<RunEvent['type'], Ended>> = {
  'policy.integrated': 'integrated',
  'policy.merged': 'merged',
  'pr.merged': 'merged',
  'pr.closed': 'closed',
  'run.dropped': 'dropped',
}

/**
 * Where a run is for the person: running, stopped, told or answered. It comes from its events
 * alone, so every process gives the same answer.
 */
export function standing(run: Pick<RunState, 'id' | 'slug'>, events: RunEvent[]): Standing {
  const state: Standing = { told: false, running: false, reviewed: false, escalations: [] }
  let stoppedAt = events[0]?.at ?? ''
  let asked: string | undefined
  const close = (at: string, how: Ended) => {
    const last = state.escalations.at(-1)
    if (last && !last.ended) last.ended = { at, how }
  }
  const leave = (at: string, how: Ended) => {
    close(at, how)
    delete state.stop
    delete state.refused
  }
  for (const event of events) {
    const ending = ENDINGS[event.type]
    if (ending) leave(event.at, ending)
    // Recorded work after the stop is the person's own, so they need no reminder of it. A pending
    // answer is judged first, because it may no longer fit.
    else if (state.stop && !state.answer && !unattended(event.type)) {
      close(event.at, 'continued by the person')
      state.told = true
    }
    switch (event.type) {
      case 'headless.stopped':
      case 'factory.stopped':
        leave(event.at, 'stopped again')
        if (event.stop.reason !== 'endpoint') state.stop = event.stop
        // The same change of its task is told once, however many times it is read.
        state.told = event.stop.task !== undefined && event.stop.task === asked
        if (state.told) delete state.escalations.at(-1)?.ended
        state.running = false
        state.reviewed = false
        stoppedAt = event.at
        break
      case 'headless.started':
        leave(event.at, 'continued by the person')
        state.running = true
        break
      case 'policy.reviewed':
      case 'pr.ready':
        state.reviewed = true
        break
      case 'factory.escalated':
        state.told = true
        asked = state.stop?.task
        state.escalations.push({
          run: run.id,
          slug: run.slug,
          kind: event.kind,
          message: event.message,
          next: event.next,
          ...(event.url ? { url: event.url } : {}),
          since: stoppedAt,
          sends: 0,
        })
        break
      case 'factory.notified': {
        const last = state.escalations.at(-1)
        if (!last) break
        last.notification = event.state
        if (event.state === 'attempted') last.sends += 1
        break
      }
      case 'factory.answered': {
        state.answer = { id: event.id, text: event.text }
        const last = state.escalations.at(-1)
        if (last && !last.ended) last.answered = event.at
        break
      }
      case 'factory.resumed':
        delete state.answer
        leave(event.at, 'answered')
        break
      case 'factory.answer-refused':
        delete state.answer
        close(event.at, 'answer refused')
        state.told = false
        state.refused = event.message
        break
    }
  }
  return state
}

/** What kind of help a stop needs, which decides whether the person is told at once. */
export function escalationKindOf(stop: Stop): Kind {
  if (stop.reason === 'limit' || stop.reason === 'timeout') return 'limit'
  if (stop.reason !== 'person') return 'refusal'
  return isQuestion(stop) ? 'question' : 'decision'
}

/** The words of the client, when it ended its turn with a question, say more than the stop. */
export function stopText(run: RunState, stop: Stop): string {
  return askedWords(stop, run.headless?.turns.at(-1)) || stop.message
}

/** Why nothing new starts, with since when and what to do. */
export const pauseLine = ({ since, message, next }: Value<typeof intakePause>) =>
  `Nothing new since ${since}: ${message} ${next}`

/**
 * What to do about a stop, with `wl answer`. It leaves the words for the watch and does not run
 * anything here.
 */
export const answerNext = (slug: string, next: string) =>
  next.replaceAll(`wl run ${slug} --reply`, `wl answer ${slug}`)

const FINISHED = ['dropped', 'closed', 'released', 'learned']
/** The factory answers for what it took. A proposal or a signal that the person started is their own work. */
export const takenByFactory = (
  run: Pick<RunState, 'tracker' | 'maintenance' | 'signal' | 'goalOf'>,
) =>
  Boolean(
    run.goalOf?.policy ||
      (run.tracker &&
        (!run.signal || run.signal.policy) &&
        (!run.maintenance || run.maintenance.policy)),
  )
/** The factory's own runs that can still move. Give it the runs when they were listed already. */
export const openRuns = (store: string, root: string, runs = readableRuns(store, root)) =>
  runs.filter(
    (run) =>
      run.repo === root &&
      !run.damaged &&
      takenByFactory(run) &&
      !run.integrated &&
      !run.policyMerge?.commit &&
      !FINISHED.includes(run.phase),
  )

/**
 * The person let a stopped run go on: they allowed more rounds or accepted what was open (#523), or
 * said how the criteria are that only they can check, or go on although the task changed.
 */
export const letThrough = (run: RunState, state: Pick<Standing, 'stop'>) =>
  // What is ready to merge needs no turn. The pass that merges looks at it again by itself.
  (taskAccepted(run, state.stop) && !(run.ready && !run.integrationBase)) ||
  (!run.factoryStop &&
    (criteriaSettled(run, run.headless?.stop) ||
      Boolean(
        run.headless?.stop?.held &&
          run.gate &&
          !run.gate.stopped &&
          !run.gate.qa?.stopped &&
          (!run.gate.qa ||
            run.gate.qa.used < run.gate.qa.rounds ||
            run.gate.qa.accepted ||
            run.gate.qa.reviews.at(-1)?.passed),
      )))

/** The person goes on with the work although its task changed (#665). */
export const taskAccepted = (run: RunState, stop?: Stop) =>
  Boolean(stop?.task && run.tasksAccepted?.includes(stop.task))

/** The allowance of the day ended this run, and there is one again. */
export const dayResumes = (run: RunState, now: number) => {
  const { resumes } = (!run.factoryStop && run.headless?.stop) || {}
  return resumes !== undefined && Date.parse(resumes) <= now
}

const waited = (since: string, until: number) =>
  Math.max(0, Math.round((until - Date.parse(since)) / 1000))

/** Every escalation of the given runs, with the time each waited until it ended or until now. */
export function escalationsOf(store: string, runs: readonly RunState[], now: number): Escalation[] {
  return runs
    .flatMap((run) => standing(run, readRun(store, run.id)).escalations)
    .map((entry) => ({
      ...entry,
      waited: waited(entry.since, entry.ended ? Date.parse(entry.ended.at) : now),
    }))
    .sort((a, b) => a.since.localeCompare(b.since))
}

/** A time as people say it. It loses the seconds of anything longer than a minute. */
export function duration(seconds: number) {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** wl status leaves the active runs out, because it already lists them with their work. */
export function watchLines(factory: FactoryState | null, active = true): string[] {
  const watch = factory?.watch
  if (!factory || !watch || factory.phase === 'stopped') return []
  if (watch.stale)
    return [
      `The factory watch started at ${watch.started} is stale: its process ${watch.pid} is gone. Replace it with wl factory --watch.`,
    ]
  return [
    `Watching since ${watch.started}, every ${watch.interval} minutes. Pass ${watch.pass}${watch.nextPass ? `, next at ${watch.nextPass}` : ''}.`,
    ...(watch.waiting ? [watch.waiting] : []),
    ...(watch.paused ? [pauseLine(watch.paused)] : []),
    ...(watch.empty ? ['There are no tasks left to take.'] : []),
    ...(active && watch.active.length ? [`In progress: ${watch.active.join(', ')}.`] : []),
    ...(watch.notes ?? []),
  ]
}

/** Each time that a run waited for the person, with how it ended. */
export const escalationLines = (entries: readonly Escalation[]) =>
  entries.map(
    (entry) =>
      `- ${entry.slug} (${entry.kind}): ${entry.ended ? `waited ${duration(entry.waited)}, ${entry.ended.how}` : `waiting for ${duration(entry.waited)}`}${entry.notification ? `, notification ${entry.notification === 'sent' ? 'sent' : entry.notification === 'failed' ? `failed ${entry.sends} time(s)` : 'unconfirmed'}` : ''}. ${entry.message}`,
  )
