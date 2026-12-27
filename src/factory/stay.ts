// A watch that nobody has to start again (#548). It waits where wl factory --watch would end, and
// what ended by an error starts again later each time, so a failure cannot become a loop.

import { activePolicy, type Policy, policySummary } from '../policy/policy.js'
import { pauseAfter, systemClock } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { ownProcess } from '../shared/processes.js'
import { readNotices } from '../state/notices.js'
import {
  type FactoryService,
  logService,
  machineStarted,
  readHold,
  readService,
  saveService,
} from '../state/service.js'
import { takeRepositoryTask } from '../state/store.js'
import { factorySetting } from './settings.js'
import { type Known, policyNotices, tellNotices } from './tell.js'
import { watchFactory } from './watch.js'
import type { WatchOptions } from './watch-state.js'

const MINUTE = 60_000
/** A watch that worked for this long was not failing, so an error after it counts as the first. */
const STEADY = 60 * MINUTE

export interface StayOptions
  extends Pick<WatchOptions, 'root' | 'store' | 'io'>,
    Partial<Pick<WatchOptions, 'interval' | 'parallel'>> {
  options: { client?: string; model?: string }
  /** Calls `leave` when the process has to end. Returns how to stop listening. */
  listen?: (leave: () => void) => () => void
  booted?: number
  watch?: typeof watchFactory
}

/**
 * The system ends the service when the machine restarts. The client in the middle of a turn ends
 * too, and recording that as its failure would leave the run waiting for the person. The process
 * ends before anything records it, and the next watch recovers the run as after a crash.
 */
function onSignals(leave: () => void) {
  const end = () => {
    leave()
    process.nextTick(() => process.exit(EXIT.ok))
  }
  const signals = ['SIGINT', 'SIGTERM'] as const
  for (const signal of signals) process.on(signal, end)
  return () => {
    for (const signal of signals) process.removeListener(signal, end)
  }
}

/**
 * The watch as a service. Only one can work in a repository. It ends when its process is asked to,
 * and not when the day or the policy ends.
 */
export async function stayFactory(input: StayOptions): Promise<number> {
  const { root, store, options, listen = onSignals, booted = machineStarted() } = input
  const { watch = watchFactory } = input
  const kept = (print: (text: string) => void) => (text: string) => {
    logService(store, root, input.io.env, text)
    print(text)
  }
  const io: Io = { ...input.io, out: kept(input.io.out), err: kept(input.io.err) }
  const clock = io.clock ?? systemClock
  const iso = (at: number) => new Date(at).toISOString()
  const release = takeRepositoryTask(store, root, 'factory service')
  if (!release)
    throw new CliError(
      'A factory service already works in this repository.',
      EXIT.refused,
      'look at it with wl factory service status.',
    )
  const before = readService(store, root)
  const started = iso(clock.now())
  let record: FactoryService = {
    ...ownProcess(),
    started,
    state: 'waiting',
    since: started,
    failures: before?.failures ?? 0,
    ...(before?.failure ? { failure: before.failure } : {}),
    ...(before?.told ? { told: before.told } : {}),
  }
  let leaving = false
  let said: string | undefined

  const save = (
    state: FactoryService['state'],
    { message, until }: Pick<FactoryService, 'message' | 'until'> = {},
  ) => {
    const { message: _, until: __, ...rest } = record
    if (record.state !== state || record.message !== message || record.until !== until) {
      const since = record.state === state ? record.since : iso(clock.now())
      record = {
        ...rest,
        state,
        since,
        ...(message ? { message } : {}),
        ...(until ? { until } : {}),
      }
    }
    saveService(store, root, record)
    if (message && message !== said) io.out(`${iso(clock.now()).slice(0, 16)}Z ${message}`)
    said = message
  }
  const forget = () => {
    const { failure: _, told: __, ...kept } = record
    record = { ...kept, failures: 0 }
  }
  const failed = (failure: string, workedFrom: number, at: number) => {
    const { told: _, ...kept } = record
    const failures = at - workedFrom >= STEADY ? 1 : record.failures + 1
    record = { ...kept, failures, failure }
    return at + pauseAfter(failures)
  }
  const hold = () => readHold(store, root)
  const startedSince = (at: string) => {
    const last = hold()
    return Boolean(last && !last.held && last.at > at)
  }
  const wait = (until: number, wake: () => boolean) =>
    clock.sleep(until, () => leaving || Boolean(hold()?.held) || wake())
  const interval = () => input.interval ?? factorySetting(root, store, 'factory-interval')

  // A process that was killed could not say so. When the machine itself restarted, nothing failed.
  let resumes = before?.state === 'pausing' && before.until ? Date.parse(before.until) : 0
  if (before?.state === 'watching' && Date.parse(before.since) > booted)
    resumes = failed(
      'Its process ended without saying why.',
      Date.parse(before.since),
      // When it died is unknown, so it is taken to have been now.
      clock.now(),
    )
  if (before && startedSince(before.since)) {
    forget()
    resumes = 0
  }

  const stopListening = listen(() => {
    leaving = true
    save('ended')
  })
  try {
    while (!leaving) {
      const now = clock.now()
      if (hold()?.held) {
        save('stopped', { message: 'It was stopped. Go on with wl factory start.' })
        await clock.sleep(now + interval() * MINUTE, () => leaving || !hold()?.held)
        // Starting it again is also the answer of the person to what failed before.
        if (!hold()?.held) {
          forget()
          resumes = 0
        }
        continue
      }
      if (record.failures > factorySetting(root, store, 'factory-restarts')) {
        const message = `It failed ${record.failures} times in a row and takes no more work. The last time: ${record.failure} Go on with wl factory start.`
        save('gave up', { message })
        const { since } = record
        const next = 'wl factory start'
        await tell({ paused: [{ key: `gave up ${since}`, text: message, next }] })
        record = { ...record, told: heard() }
        saveService(store, root, record)
        await wait(now + interval() * MINUTE, () => startedSince(since))
        if (startedSince(since)) {
          forget()
          resumes = 0
        }
        continue
      }
      if (now < resumes) {
        const until = iso(resumes)
        save('pausing', {
          message: `An error ended it, and it starts again at ${until}. ${record.failure}`,
          until,
        })
        const { since } = record
        await wait(resumes, () => startedSince(since))
        if (startedSince(since)) {
          forget()
          resumes = 0
        }
        continue
      }
      let grant: Policy
      try {
        grant = activePolicy(store, root, now)
      } catch (error) {
        if (!(error instanceof CliError)) throw error
        save('waiting', {
          message: `${error.message} It takes no work until there is a new one: wl policy grant.`,
        })
        await tell({ policy: policyNotices({ root, store }, now) })
        await wait(now + interval() * MINUTE, () => policySummary(store, root, clock.now()).active)
        continue
      }
      save('watching')
      try {
        await watch({
          root,
          store,
          io,
          grant,
          // A setting is for every policy, so a smaller one only lowers it.
          parallel: Math.min(
            input.parallel ?? factorySetting(root, store, 'factory-parallel'),
            grant.runs,
          ),
          interval: interval(),
          options,
        })
        if (!leaving && clock.now() - now >= STEADY) forget()
      } catch (error) {
        // What wl refuses with a reason is not a failure: it can be right at the next look.
        if (!(error instanceof CliError) || error.code === EXIT.unexpected) {
          const at = clock.now()
          resumes = failed(
            `${error instanceof Error ? error.message : error}`.replace(/\.?$/, '.'),
            now,
            at,
          )
          save('pausing', {
            message: `An error ended it. ${record.failure}`,
            until: iso(resumes),
          })
          throw error
        }
        save('waiting', { message: `${error.message} Next: ${error.next}` })
        await wait(clock.now() + interval() * MINUTE, () => false)
      }
    }
    return EXIT.ok
  } finally {
    stopListening()
    release()
  }

  function tell(known: Known) {
    return tellNotices({ root, store, io }, { now: clock.now(), retry: true, known })
  }

  /** How the message about giving up went, for the record that wl factory service status shows. */
  function heard(): FactoryService['told'] {
    const { state } = readNotices(store, root).notices.find(({ kind }) => kind === 'paused') ?? {}
    return state === 'sent' || state === 'failed' ? state : 'nobody'
  }
}
