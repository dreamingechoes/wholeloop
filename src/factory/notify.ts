// Tell the person about a parked run through the command they bound, once for each stop.
import { loadRun } from '../build/context.js'
import type { Binding } from '../integrations/bindings.js'
import { replyProblem } from '../run/reply.js'
import { lastSeen, lostAnswer, notLookedAt, record } from '../seen/record.js'
import type { Io } from '../shared/io.js'
import { runCommand } from '../shared/process.js'
import { withoutSecrets } from '../shared/secrets.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun } from '../state/store.js'
import {
  answerNext,
  type Escalation,
  escalationKindOf,
  type Standing,
  standing,
  stopText,
} from './escalation.js'
import { cause } from './pass.js'

export const SENDS = 3
const SEND_TIMEOUT_MS = 10_000

export type Told = Omit<Escalation, 'waited'>

/** Record why the run waits, in the words and with the next step the person will read. */
function escalate(io: Io, store: string, root: string, run: RunState, state: Standing) {
  if (!state.stop) return
  const clean = (text: string) => withoutSecrets(text, io.env)
  const { work } = loadRun(io, run.slug, 'wl factory --watch')
  // Whether an answer would be accepted now, without judging what it says.
  const answerable = !replyProblem(run, readRun(store, run.id), 'approve', work)
  const next = answerNext(run.slug, state.stop.next)
  const text = `${run.goalOf ? `Goal ${run.goalOf.slug}: ` : ''}${run.maintenance ? `Maintenance ${run.maintenance.routine}: ` : ''}${run.signal && !run.unreproduced ? `Signal ${run.signal.item} of ${run.signal.source}: ` : ''}${stopText(run, state.stop)}`
  const url = run.pr?.url || run.tracker?.url
  appendEvent(store, run.id, root, {
    type: 'factory.escalated',
    kind: state.refused ? 'refusal' : escalationKindOf(state.stop),
    message: clean(
      state.refused ? `Your answer was not used. ${state.refused} It was asked: ${text}` : text,
    ),
    next: clean(
      state.refused && !answerable
        ? `Continue from the recorded state with wl run ${run.slug}.`
        : next,
    ),
    ...(url ? { url: clean(url) } : {}),
  })
}

export interface About {
  slug: string
  kind: string
  text: string
  next: string
  url?: string | undefined
}

/** Run the command that the person bound, with one message in its environment. */
export async function sendAbout(
  io: Io,
  root: string,
  binding: Binding,
  about: About,
): Promise<boolean> {
  const { exitCode } = await runCommand(binding.source, {
    cwd: root,
    timeoutMs: SEND_TIMEOUT_MS,
    killGraceMs: 1000,
    env: {
      ...io.env,
      WHOLELOOP_NOTIFY_SLUG: about.slug,
      WHOLELOOP_NOTIFY_KIND: about.kind,
      WHOLELOOP_NOTIFY_TEXT: withoutSecrets(about.text, io.env),
      WHOLELOOP_NOTIFY_NEXT: about.next,
      WHOLELOOP_NOTIFY_URL: about.url,
    },
  })
  return exitCode === 0
}

/** Writes in the log of a parked run how its message went. */
export const sendParked =
  (store: string, root: string, told: Told) =>
  (state: Extract<RunEvent, { type: 'factory.notified' }>['state']) => {
    appendEvent(store, told.run, root, { type: 'factory.notified', state })
    if (state !== 'attempted')
      record({ root, store, run: told.run }, notLookedAt('notice', told.kind, state === 'sent'))
  }

/** Escalate every stop the person has not heard of. Failed sends are due again once per pass. */
export function parkedRuns(
  io: Io,
  store: string,
  root: string,
  runs: readonly RunState[],
  retry: boolean,
  notes: string[],
): { escalated: Told[]; due: Told[] } {
  const escalated: Told[] = []
  const due: Told[] = []
  for (const run of runs) {
    const read = () => standing(run, readRun(store, run.id))
    let state = read()
    // A person who already answered knows about the stop, and one of the day needs nobody.
    if (!state.stop || state.answer || state.stop.resumes) continue
    const isNew = !state.told
    if (isNew) {
      try {
        escalate(io, store, root, run, state)
      } catch (error) {
        // One unreadable run must not keep the others from the person.
        notes.push(`${run.slug}: ${cause(error)}`)
        continue
      }
      state = read()
    }
    const told = state.escalations.at(-1)
    if (!told || told.ended) continue
    // The watch that was sending it is gone, and one that may have arrived is not repeated.
    if (
      retry &&
      told.notification === 'attempted' &&
      lastSeen(run, 'notice')?.result !== 'not known'
    )
      lostAnswer(
        { root, store, run: run.id },
        { action: 'notice', asked: told.kind },
        'wl ended before its command did',
      )
    if (isNew) escalated.push(told)
    if (told.sends < SENDS && (!told.sends || (retry && told.notification === 'failed')))
      due.push(told)
  }
  return { escalated, due }
}
