// One pass of a watch: what is open goes on first, then what the person asked for, then the queue, and
// the work that the factory finds by itself takes the places that are left.

import type { Policy } from '../policy/policy.js'
import { settleCuts } from '../run/after-cut.js'
import { interruptionLine, interruptionOf } from '../run/interruption.js'
import { recoverRun } from '../run/recovery.js'
import { settleTasks } from '../seen/tasks.js'
import { signalsPass } from '../signals/pass.js'
import { unownedLock } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { readRun } from '../state/store.js'
import { keepProofs } from '../view/proof/keep.js'
import { lookAfterReady } from './after-ready.js'
import { finishComment, repeatComments } from './comment.js'
import { dayResumes, letThrough, openRuns, standing } from './escalation.js'
import { prepareIntegration } from './integration.js'
import { moveCards } from './move.js'
import { cause as causeOf } from './pass.js'
import { lookAtPulls } from './pulls.js'
import { readQueue } from './queue.js'
import { offer } from './watch-jobs.js'
import { spentDay } from './watch-limits.js'
import {
  answers,
  busySlugs,
  type Job,
  log,
  pause,
  say,
  unanswered,
  type Watch,
} from './watch-state.js'
import { awaitsIntegration, goalsFor, inPlace, proposalsFor, signalsFor } from './work.js'

/** Settle a run whose controller died, before it or anything new takes a slot. */
async function recover(watch: Watch, { slug, id, repo, headless }: RunState, current: Policy) {
  const { store, notes, io, factory } = watch
  const seen = interruptionOf(store, { id, repo })
  if (seen?.lock) notes.push(`${slug}: nothing shows who holds it. ${unownedLock(seen.lock)}`)
  if (!seen?.interrupted) return false
  // A run that waits for the day's allowance was recovered in an earlier pass.
  if (!headless?.interrupted)
    say(watch, `Recovering ${slug}: ${interruptionLine(seen.interrupted, slug)}.`)
  try {
    if (!(await recoverRun(slug, io, current))) return true
    await finishComment(factory, slug)
    return false
  } catch (error) {
    notes.push(`${slug}: ${causeOf(error)} The next pass tries again.`)
    return false
  }
}

/** The runs that can go on. The ones left half done are apart, because they go before the others. */
async function openWork(watch: Watch, current: Policy, busy: Set<string>, now: number) {
  const { store, root, jobs } = watch
  const interrupted: Job[] = []
  let answered = 0
  for (const run of openRuns(store, root)) {
    if (busy.has(run.slug)) continue
    const state = standing(run, readRun(store, run.id))
    if (state.running) {
      if (await recover(watch, run, current)) interrupted.push({ key: run.id, run })
      continue
    }
    // This queue has one controller, so an item it claimed and never began has none now.
    if (!run.headless && !state.stop && run.phase === 'planning') {
      interrupted.push({ key: run.id, run })
      continue
    }
    // The day before left it half done, so it goes on before anything else.
    if (state.stop?.resumes && !state.answer) {
      if (dayResumes(run, now)) interrupted.push({ key: run.id, run })
      continue
    }
    if (state.answer) {
      answered += 1
      jobs.push({ key: run.id, run, answer: state.answer.id })
    } else if (letThrough(run, state)) jobs.push({ key: run.id, run })
    else if (
      current.until === 'integrated' &&
      awaitsIntegration(run, current) &&
      (!state.stop || state.reviewed)
    )
      jobs.push({ key: run.id, run })
  }
  return { interrupted, answered }
}

/** What is already open goes before anything new. */
async function publishedWork(watch: Watch, current: Policy, busy: Set<string>, now: number) {
  const { factory, jobs } = watch
  const pulls = now >= watch.silence.host.until ? lookAtPulls(factory, current, busy) : undefined
  if (pulls?.silent) unanswered(watch, 'host', now)
  else if (pulls) answers(watch, 'host')
  await settleTasks(factory, current)
  const after = await lookAfterReady(factory, current, pulls, {
    ...{ busy, spent: Boolean(watch.waiting), now },
  })
  watch.hostNotices = after.notices ?? watch.hostNotices
  for (const line of after.said) say(watch, line)
  if (after.harm) pause(watch, after.harm, now)
  for (const run of [...(pulls?.due ?? []), ...after.due])
    if (!jobs.some(({ key }) => key === run.id)) jobs.push({ key: run.id, run })
}

/** The signals and the goals of the policy. */
async function ownWorkFirst(watch: Watch, current: Policy, now: number) {
  const { factory, io, notes, active, jobs } = watch
  await signalsPass(factory, current, io.env, now, notes)
  // Its number costs no turn, so a goal that is over is said on a day without allowance too.
  const goals = await goalsFor(factory, current, now)
  watch.goalStops = goals.stops
  if (watch.waiting) return
  for (const candidate of inPlace([...signalsFor(factory, current, now), ...goals.work])) {
    const { signal, goal, item } = candidate
    const key = goal ? `goal ${goal.slug}` : `signal ${signal?.source} ${item.id}`
    if (!active.has(key)) jobs.push({ key, candidate })
  }
}

async function lookAtQueue(
  watch: Watch,
  current: Policy,
  source: Parameters<typeof readQueue>[2],
  now: number,
) {
  const { root, io, notes } = watch
  try {
    watch.queue = await readQueue(root, io.env, source, notes)
    answers(watch, 'queue')
    const { paused } = watch
    if (paused?.kind === 'service' && !paused.client && !paused.environment)
      pause(watch, undefined, now)
    offer(watch, current)
  } catch (error) {
    const until = unanswered(watch, 'queue', now)
    // Once is a moment without a network, and the next pass is soon enough.
    if (until)
      pause(
        watch,
        {
          kind: 'service',
          message: causeOf(error),
          next: `It tries again at ${until}.`,
          until,
        },
        now,
      )
    else notes.push(`${causeOf(error)} The next pass tries again.`)
  }
}

/** The queue goes first, and maintenance takes the places that are left. */
async function maintenance(watch: Watch, current: Policy, now: number) {
  if (!watch.waiting)
    for (const candidate of await proposalsFor(watch.factory, current, now)) {
      const key = `maintenance ${candidate.routine} ${candidate.item.id}`
      if (!watch.active.has(key)) watch.jobs.push({ key, candidate })
    }
  // With nothing to take, the problem is still looked at, so that its end is seen.
  const queueSilent = now < watch.silence.queue.until
  if (
    watch.paused &&
    !watch.waiting &&
    !queueSilent &&
    !watch.jobs.some(({ candidate }) => candidate)
  )
    pause(watch, (await watch.intake.look(current, now)).paused, now)
}

/**
 * Look at everything once and leave in the watch what can start now. An error leaves no work for
 * this pass, and the next one tries again.
 */
export async function openPass(watch: Watch, now: number) {
  const { root, store, io, notes, factory } = watch
  watch.pass += 1
  notes.length = 0
  watch.jobs = []
  watch.queue = []
  watch.offered.clear()
  watch.news = []
  watch.reading = { root, store, env: io.env, said: new Map() }
  let queued = 0
  let answered = 0
  try {
    const { current, queue: binding } = watch.authorized()
    watch.waiting = spentDay(watch, current, now)
    const busy = busySlugs(watch)
    // Whatever ended the last watch, a power cut too, is over when this one begins.
    if (watch.pass === 1)
      for (const line of settleCuts(store, root, openRuns(store, root))) say(watch, line)
    const open = await openWork(watch, current, busy, now)
    answered = open.answered
    await publishedWork(watch, current, busy, now)
    watch.jobs.unshift(...open.interrupted)
    // What the person did since the last pass, such as a merge or a drop, is on the board too.
    await moveCards(factory)
    await repeatComments(factory)
    await ownWorkFirst(watch, current, now)
    if (!watch.waiting && binding && now >= watch.silence.queue.until)
      await lookAtQueue(watch, current, binding.source, now)
    queued = watch.queue.length
    if (current.until === 'integrated' && watch.jobs.length && !watch.active.size) {
      try {
        prepareIntegration(root, store, io, current)
      } catch (error) {
        watch.jobs = []
        notes.push(`${causeOf(error)} The next pass tries again.`)
      }
    }
    await maintenance(watch, current, now)
  } catch (error) {
    watch.jobs = []
    notes.push(`${causeOf(error)} The next pass tries again.`)
  }
  keepProofs({ root, store, env: io.env, now }, notes)
  log(watch, {
    type: 'factory.passed',
    pass: watch.pass,
    queued,
    answered,
    ...(watch.waiting ? { waiting: watch.waiting } : {}),
    ...(notes.length ? { notes: [...new Set(notes)] } : {}),
    ...(watch.news.length ? { left: watch.news } : {}),
  })
}
