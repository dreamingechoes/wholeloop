// Keep taking work within the policy until it ends or the person stops it. Active runs hold a slot
// each. A run that needs the person gives its slot back, and only their answer resumes it.

import { policySummary } from '../policy/policy.js'
import { nextUtcDay } from '../shared/clock.js'
import { EXIT } from '../shared/errors.js'
import { claimFactory, readFactory, requestStop, saveFactory } from '../state/factory.js'
import { endLeft, leftLine } from '../state/running.js'
import { keepProofs } from '../view/proof/keep.js'
import { cause as causeOf } from './pass.js'
import { factoryReportFor, printFactory } from './report.js'
import { fill, offer } from './watch-jobs.js'
import { ending } from './watch-limits.js'
import { openPass } from './watch-pass.js'
import {
  log,
  openWatch,
  publish,
  say,
  WATCH,
  type Watch,
  type WatchOptions,
} from './watch-state.js'
import { publishIntegration, tell, tellPause } from './watch-tell.js'
import { requireChosenClients, requireIntake } from './work.js'

/** Sleep until the next pass, or until something that it started ends or the person says something. */
async function rest(watch: Watch) {
  const { store, root, io, clock, every, closing } = watch
  const wake = () =>
    watch.settled ||
    (!closing &&
      (readFactory(store, root)?.phase !== 'running' ||
        io.updated?.() !== undefined ||
        !policySummary(store, root, clock.now()).active))
  await clock.sleep(closing ? clock.now() + every : watch.next, wake)
}

/** Look, start what can start and say it, until the watch closes and nothing is left working. */
async function keepWatching(watch: Watch) {
  const { clock, every, notes } = watch
  for (;;) {
    const ended = watch.settled
    watch.settled = false
    const now = clock.now()
    watch.closing ??= ending(watch)
    const due = !watch.closing && now >= watch.next
    if (due) {
      // A run of this watch can have been ended by the system, which says nothing to the watch.
      for (const left of await endLeft(watch.store, watch.io.env))
        if (left.first) say(watch, leftLine(left))
      await openPass(watch, now)
      watch.next = clock.now() + every
    }
    try {
      // What just ended can be what another item waited for.
      if (ended && !due && !watch.closing && watch.waits.left.length && watch.queue.length)
        offer(watch, watch.authorized().current)
      if (!watch.closing) await fill(watch, now)
    } catch (error) {
      // Settings can be unreadable for a moment while the person edits them.
      watch.jobs = []
      notes.push(`${causeOf(error)} The next pass tries again.`)
    }
    if (watch.closing) watch.jobs = []
    publishIntegration(watch)
    await tell(watch, due, now)
    tellPause(watch)
    if (watch.closing && !watch.active.size) return
    const { waiting, paused } = watch
    if (waiting) watch.next = Math.min(watch.next, nextUtcDay(now))
    // Once that moment passed, the run that tries again says how it is, and no pass has to hurry.
    const until = paused?.until ? Date.parse(paused.until) : 0
    if (until > clock.now()) watch.next = Math.min(watch.next, until)
    if (waiting !== watch.announced && waiting) say(watch, waiting)
    watch.announced = waiting
    publish(watch, watch.closing ? undefined : watch.next)
    await rest(watch)
  }
}

/**
 * Look, start what fits and wait, until the policy ends or somebody stops it. When it ends, every
 * run that it started has written down where it is.
 */
export async function watchFactory(input: WatchOptions): Promise<number> {
  const { root, store, io, grant, parallel, interval, options } = input
  requireIntake(root, io, grant)
  requireChosenClients({ root, store, io, options, usage: WATCH }, grant)
  const watch = openWatch(input)
  const { started, clock, notes, working } = watch

  const interrupted = () => requestStop(store, root)
  const claim = claimFactory(store, root, () => {
    // Before the record says that it runs: whoever reads that may interrupt it at once.
    process.once('SIGINT', interrupted)
    process.once('SIGTERM', interrupted)
    saveFactory(store, root, {
      phase: 'running',
      started,
      ...(watch.pull ? { integrationPullRequest: watch.pull } : {}),
    })
    publish(watch, watch.next)
  })
  try {
    log(watch, { type: 'factory.watch-started', interval, parallel, pid: process.pid })
    if (claim.replaced) say(watch, `Replaced the stale watch started at ${claim.replaced}.`)
    say(
      watch,
      `Watching ${watch.pinned ? 'the queue' : 'what the policy names'} every ${interval} minutes. End it with wl factory stop.`,
    )
    await keepWatching(watch)
    return EXIT.ok
  } finally {
    // The queue stays held until every run this watch started has recorded where it stopped.
    await Promise.all(working)
    process.removeListener('SIGINT', interrupted)
    process.removeListener('SIGTERM', interrupted)
    const { reason, message } = watch.closing ?? {
      reason: undefined,
      message: 'The watch ended unexpectedly.',
    }
    watch.waiting = undefined
    publish(watch)
    keepProofs({ root, store, env: io.env, now: clock.now() }, notes)
    saveFactory(store, root, {
      phase: 'stopped',
      started,
      ...(reason && reason !== 'updated' ? { reason } : {}),
      message,
      ...(watch.pull ? { integrationPullRequest: watch.pull } : {}),
      ...(notes.length ? { notes: [...new Set(notes)] } : {}),
    })
    log(watch, { type: 'factory.watch-ended', reason: reason ?? 'unexpected', message })
    claim.release()
    printFactory(io, factoryReportFor(root, store, io, Date.parse(started)), options.json)
  }
}
