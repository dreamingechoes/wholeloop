// Keep taking work within the policy until it ends or the person stops it. Active runs hold a slot
// each. A run that needs the person gives its slot back, and only their answer resumes it.

import type { GoalStop } from '../goal/intake.js'
import {
  activeOn,
  activePolicy,
  ask,
  budgetProblem,
  type Policy,
  policySummary,
  usageFor,
} from '../policy/policy.js'
import { rehearsalNotices } from '../rehearse/record.js'
import { interruptionLine, interruptionOf } from '../run/interruption.js'
import { recoverRun } from '../run/recovery.js'
import { differentNotices, settleTasks } from '../seen/tasks.js'
import { nextUtcDay, systemClock } from '../shared/clock.js'
import { EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { ownProcess } from '../shared/processes.js'
import { startsOwnWork } from '../signals/grant.js'
import { signalsPass } from '../signals/pass.js'
import {
  claimFactory,
  type FactoryState,
  readFactory,
  requestStop,
  saveFactory,
  saveWatch,
  unownedLock,
} from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { findRun, listRuns } from '../state/runs.js'
import { appendWatchEvent, newRunId, readRun } from '../state/store.js'
import { keepProofs } from '../view/proof/keep.js'
import { lookAfterReady } from './after-ready.js'
import { beforeOwnWork, type Choice, chooseItems } from './choose.js'
import { finishComment, repeatComments } from './comment.js'
import { dayResumes, letThrough, openRuns, pauseLine, standing } from './escalation.js'
import { integrationPullRequest, prepareIntegration } from './integration.js'
import { moveCards } from './move.js'
import { parkedRuns } from './notify.js'
import { cause as causeOf, type Factory, type Share, spentSince } from './pass.js'
import { openIntake, pausedNow, samePause } from './pause.js'
import { lookAtPulls } from './pulls.js'
import { grantedBindings, type Queued, readQueue, taskBindings } from './queue.js'
import { factoryReportFor, printFactory } from './report.js'
import { heldNotices } from './rollouts.js'
import {
  authorNotices,
  emptyNotice,
  goalNotices,
  type Notice,
  pauseNotices,
  policyNotices,
  reviewNotices,
  tellNotices,
} from './tell.js'
import {
  advance,
  awaitsIntegration,
  type Candidate,
  goalsFor,
  goesLast,
  inPlace,
  ownWork,
  proposalsFor,
  requireChosenClients,
  requireIntake,
  signalsFor,
  take,
} from './work.js'

export const WATCH =
  'wl factory --watch [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--json]'

type Ending = { reason: NonNullable<FactoryState['reason']>; message: string }
/** A run to carry on, with the person's answer when it has one, or a queue item to take. */
type Job =
  | { key: string; run: RunState; answer?: string; candidate?: undefined }
  | { key: string; run?: undefined; candidate: Candidate }
interface Active {
  slug: string
  since: number
  reserved: Share
}

export interface WatchOptions {
  root: string
  store: string
  io: Io
  grant: Policy
  parallel: number
  interval: number
  options: { client?: string; model?: string; json?: boolean }
}

const HOUR = 60 * 60_000
const iso = (at: number) => new Date(at).toISOString()

export async function watchFactory(input: WatchOptions): Promise<number> {
  const { root, store, io, grant, parallel, interval, options } = input
  const clock = io.clock ?? systemClock
  const every = interval * 60_000
  requireIntake(root, io, grant)
  requireChosenClients({ root, store, io, options, usage: WATCH }, grant)
  // Undefined when the policy has routines, signals or goals alone.
  const pinned = grantedBindings(grant, root, store).queue && grant.queue

  const started = iso(clock.now())
  const id = newRunId('watch')
  const notes: string[] = []
  const active = new Map<string, Active>()
  const working = new Set<Promise<void>>()
  let jobs: Job[] = []
  let pass = 0
  let next = clock.now()
  let waiting: string | undefined
  let settled = false
  let closing: Ending | undefined
  const before = readFactory(store, root)
  let pull = before?.integrationPullRequest
  let queue: Queued[] = []
  let reading: Parameters<typeof chooseItems>[0]['reading'] = {
    ...{ root, store, env: io.env, said: new Map() },
  }
  const offered = new Set<string>()
  let waits: Pick<Choice, 'left' | 'merges'> = { left: [], merges: [] }
  // Each reason is told once, also by the watch that takes over from another.
  let told = new Map((before?.watch ?? before)?.left?.map(({ id, reason }) => [id, reason]))
  let news: Choice['left'] = []
  let integrated = -1
  let announced: string | undefined
  let paused = before?.watch?.paused ?? before?.paused
  let announcedPause = paused
  let empty: boolean | undefined
  let goalStops: GoalStop[] | undefined
  let hostNotices: Notice[] = []
  /** What did not answer, and when it is asked again. */
  const silence = { queue: { times: 0, until: 0 }, host: { times: 0, until: 0 } }

  const say = (line: string) => {
    if (!options.json) io.out(`${iso(clock.now()).slice(0, 16)}Z ${line}`)
  }
  const log = (event: Parameters<typeof appendWatchEvent>[3]) =>
    appendWatchEvent(store, id, root, event, new Date(clock.now()))
  const publish = (nextPass?: number) =>
    saveWatch(store, root, {
      started,
      ...ownProcess(),
      interval,
      pass,
      ...(nextPass ? { nextPass: iso(nextPass) } : {}),
      ...(waiting ? { waiting } : {}),
      ...(paused ? { paused } : {}),
      ...(empty ? { empty: true as const } : {}),
      active: [...active.values()].map(({ slug }) => slug),
      ...(notes.length ? { notes: [...new Set(notes)] } : {}),
      ...(waits.left.length ? { left: waits.left } : {}),
      ...(waits.merges.length ? { merges: waits.merges } : {}),
    })
  const authorized = () => {
    const current = activePolicy(store, root, clock.now())
    if (current.queue !== pinned)
      return ask(
        'The task bindings changed or were never granted. Review them and grant a policy again.',
      )
    return { current, ...grantedBindings(current, root, store) }
  }
  const factory: Factory = { root, store, io, usage: WATCH, options, notes, authorized }

  const intake = openIntake(factory)
  /** What new work runs with, which is another client while the chosen one cannot work. */
  let chosen: Factory['options'] = options

  const pause = (found: Parameters<typeof pausedNow>[0] | undefined, now: number) => {
    paused = found && pausedNow(found, paused, now)
  }
  /** Longer each time, so something that is down is not asked at every pass. */
  const unanswered = (what: keyof typeof silence, now: number) => {
    const { times } = silence[what]
    const until = now + Math.min(Math.max(HOUR, every), every * 2 ** times)
    silence[what] = { times: times + 1, until }
    return times ? iso(until) : undefined
  }

  /** A new grant replaces the limits without a restart. Only these three end the watch. */
  const ending = (): Ending | undefined => {
    if (readFactory(store, root)?.phase !== 'running')
      return { reason: 'requested', message: 'Intake stopped at the person’s request.' }
    let current: Policy
    try {
      current = activePolicy(store, root, clock.now())
    } catch (error) {
      return { reason: 'policy', message: causeOf(error) }
    }
    if (!pinned && (current.queue || !startsOwnWork(current)))
      return {
        reason: 'policy',
        message: current.queue
          ? 'The new policy has a task queue. Start the factory again to take its items.'
          : 'The new policy has no routine, no signals and no goal for the factory.',
      }
    try {
      if (pinned && taskBindings(root, store).fingerprint !== pinned)
        return { reason: 'queue', message: 'The task queue binding changed. Grant a policy again.' }
    } catch {
      // A settings file can be half written while the person edits it. The next pass reads it again.
    }
    return undefined
  }

  const spentDay = (current: Policy, now: number) => {
    const limit = budgetProblem(current, usageFor(current, store, io.env, undefined, now), true)
    return limit ? `${limit} Work resumes at ${iso(nextUtcDay(now))}.` : undefined
  }

  /** The part of the day's allowance a job may use, or null while there is none for it. */
  const allowance = (job: Job, current: Policy, slots: number, now: number) => {
    const date = iso(now).slice(0, 10)
    const { current: prior, day } = usageFor(current, store, io.env, job.run, now)
    const counted = Boolean(job.run && activeOn(job.run, date))
    if (budgetProblem(current, { day, current: { tokens: 0, seconds: 0 } }, !counted)) return null
    const used = { tokens: day.tokens ?? 0, seconds: day.seconds }
    let runs = day.runs
    // Active runs have not recorded all they will use, and a new one may not count as a run yet.
    for (const entry of active.values()) {
      const run = findRun(store, root, entry.slug)
      if (!run || !activeOn(run, date)) runs += 1
      const spent = spentSince(store, run, entry.since)
      used.tokens += Math.max(0, entry.reserved.tokens - spent.tokens)
      used.seconds += Math.max(0, entry.reserved.seconds - spent.seconds)
    }
    if (!counted && runs >= current.runs) return null
    const left = {
      tokens: current.tokens.day - used.tokens,
      seconds: current.seconds.day - used.seconds,
    }
    const among = Math.max(
      1,
      Math.min(slots, left.tokens, left.seconds, counted ? slots : current.runs - runs),
    )
    const part = (kind: keyof Share) => {
      const free = Math.floor(left[kind] / among)
      return free < 1 ? null : Math.min(free, Math.max(0, current[kind].run - (prior[kind] ?? 0)))
    }
    const tokens = part('tokens')
    const seconds = part('seconds')
    if (tokens === null || seconds === null) return null
    return {
      reserved: { tokens, seconds },
      // A resumed run is measured from its first turn, so its share starts at what it has spent.
      share: { tokens: (prior.tokens ?? 0) + tokens, seconds: prior.seconds + seconds },
    }
  }

  const begin = (
    job: Job,
    current: Policy,
    { reserved, share }: { reserved: Share; share: Share },
  ) => {
    const entry: Active = {
      slug: job.candidate
        ? `${job.candidate.routine ?? job.candidate.signal?.source ?? job.candidate.goal?.slug ?? 'item'} ${job.candidate.item.id}`
        : job.run.slug,
      since: Date.now(),
      reserved,
    }
    active.set(job.key, entry)
    if (job.candidate && !ownWork(job.candidate)) offered.add(job.candidate.item.id)
    say(`${job.candidate ? 'Taking' : 'Resuming'} ${entry.slug}.`)
    const work = job.candidate
      ? take({ ...factory, options: chosen }, job.candidate, current, share, (slug) => {
          entry.slug = slug
        })
      : advance(factory, job.run.slug, { share, answer: job.answer })
    const settle = work
      .catch((error) => {
        notes.push(`${entry.slug}: ${causeOf(error)}`)
      })
      .then(() => {
        active.delete(job.key)
        working.delete(settle)
        settled = true
      })
    working.add(settle)
  }

  /** Put what can start now after the work that is open and before maintenance. */
  const offer = (current: Policy) => {
    const { free, left, merges } = chooseItems({ queue, grant: current, reading, notes })
    waits = { left, merges }
    empty = !free.length && !left.length && !active.size && !jobs.length
    for (const item of left)
      if (told.get(item.id) !== item.reason) {
        news.push(item)
        say(`Left ${item.id}: ${item.reason}.${item.next ? ` Next: ${item.next}` : ''}`)
      }
    told = new Map(left.map(({ id, reason }) => [id, reason]))
    const items = free
      .filter(({ item: { id } }) => !offered.has(id) && !active.has(`item ${id}`))
      .map((candidate): Job => ({ key: `item ${candidate.item.id}`, candidate }))
    const others = jobs.filter(({ key }) => !key.startsWith('item '))
    jobs = beforeOwnWork(others, items, ({ candidate }) =>
      Boolean(candidate && goesLast(candidate)),
    )
  }

  const busySlugs = () => new Set([...active.values()].map(({ slug }) => slug))

  /** Give free slots to answered runs first, then to queue items. */
  const fill = async (now: number) => {
    while (jobs.length && !closing) {
      closing = ending()
      if (closing) return
      const { current } = authorized()
      const lanes = current.until === 'integrated' ? 1 : Math.min(parallel, current.runs)
      const slots = Math.min(lanes - active.size, jobs.length)
      if (slots < 1) return
      const [job] = jobs
      if (!job) return
      if (job.candidate) {
        const found = await intake.look(current, now)
        // A queue that is silent is still so while maintenance goes on.
        pause(found.paused ?? (now < silence.queue.until ? paused : undefined), now)
        if (found.paused) {
          jobs = jobs.filter(({ candidate }) => !candidate)
          continue
        }
        chosen = found.options
      } else if (job.run.headless?.stop?.project?.kind === 'base') {
        const found = await intake.base(current, now)
        if (found) {
          pause(found, now)
          jobs.shift()
          continue
        }
      }
      const granted = allowance(job, current, slots, now)
      if (!granted) {
        waiting = spentDay(current, now)
        // Later items need the same allowance. A run counted today may still go on.
        if (!job.run) return
        jobs.shift()
        continue
      }
      jobs.shift()
      begin(job, current, granted)
    }
  }

  /** Settle a run whose controller died, before it or anything new takes a slot. */
  const recover = async ({ slug, id, repo, headless }: RunState, current: Policy) => {
    const seen = interruptionOf(store, { id, repo })
    if (seen?.lock) notes.push(`${slug}: nothing shows who holds it. ${unownedLock(seen.lock)}`)
    if (!seen?.interrupted) return false
    // A run that waits for the day's allowance was recovered in an earlier pass.
    if (!headless?.interrupted)
      say(`Recovering ${slug}: ${interruptionLine(seen.interrupted, slug)}.`)
    try {
      if (!(await recoverRun(slug, io, current))) return true
      await finishComment(factory, slug)
      return false
    } catch (error) {
      notes.push(`${slug}: ${causeOf(error)} The next pass tries again.`)
      return false
    }
  }

  const open = async (now: number) => {
    pass += 1
    notes.length = 0
    jobs = []
    queue = []
    offered.clear()
    news = []
    reading = { root, store, env: io.env, said: new Map() }
    const interrupted: Job[] = []
    let queued = 0
    let answered = 0
    try {
      const { current, queue: binding } = authorized()
      waiting = spentDay(current, now)
      const busy = busySlugs()
      for (const run of openRuns(store, root)) {
        if (busy.has(run.slug)) continue
        const state = standing(run, readRun(store, run.id))
        if (state.running) {
          if (await recover(run, current)) interrupted.push({ key: run.id, run })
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
      // What is already open goes before anything new.
      const pulls = now >= silence.host.until ? lookAtPulls(factory, current, busy) : undefined
      if (pulls?.silent) unanswered('host', now)
      else if (pulls) silence.host = { times: 0, until: 0 }
      await settleTasks(factory, current)
      const after = await lookAfterReady(factory, current, pulls, {
        ...{ busy, spent: Boolean(waiting), now },
      })
      hostNotices = after.notices ?? hostNotices
      after.said.forEach(say)
      if (after.harm) pause(after.harm, now)
      for (const run of [...(pulls?.due ?? []), ...after.due])
        if (!jobs.some(({ key }) => key === run.id)) jobs.push({ key: run.id, run })
      jobs.unshift(...interrupted)
      // What the person did since the last pass, such as a merge or a drop, is on the board too.
      await moveCards(factory)
      await repeatComments(factory)
      await signalsPass(factory, current, io.env, now, notes)
      // Its number costs no turn, so a goal that is over is said on a day without allowance too.
      const goals = await goalsFor(factory, current, now)
      goalStops = goals.stops
      if (!waiting)
        for (const candidate of inPlace([...signalsFor(factory, current, now), ...goals.work])) {
          const { signal, goal, item } = candidate
          const key = goal ? `goal ${goal.slug}` : `signal ${signal?.source} ${item.id}`
          if (!active.has(key)) jobs.push({ key, candidate })
        }
      if (!waiting && binding && now >= silence.queue.until) {
        try {
          queue = await readQueue(root, io.env, binding.source, notes)
          silence.queue = { times: 0, until: 0 }
          if (paused?.kind === 'service' && !paused.client && !paused.environment)
            pause(undefined, now)
          offer(current)
        } catch (error) {
          const until = unanswered('queue', now)
          // Once is a moment without a network, and the next pass is soon enough.
          if (until)
            pause(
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
      queued = queue.length
      if (current.until === 'integrated' && jobs.length && !active.size) {
        try {
          prepareIntegration(root, store, io, current)
        } catch (error) {
          jobs = []
          notes.push(`${causeOf(error)} The next pass tries again.`)
        }
      }
      // The queue goes first, and maintenance takes the places that are left.
      if (!waiting)
        for (const candidate of await proposalsFor(factory, current, now)) {
          const key = `maintenance ${candidate.routine} ${candidate.item.id}`
          if (!active.has(key)) jobs.push({ key, candidate })
        }
      // With nothing to take, the problem is still looked at, so that its end is seen.
      const queueSilent = now < silence.queue.until
      if (paused && !waiting && !queueSilent && !jobs.some(({ candidate }) => candidate))
        pause((await intake.look(current, now)).paused, now)
    } catch (error) {
      jobs = []
      notes.push(`${causeOf(error)} The next pass tries again.`)
    }
    keepProofs({ root, store, env: io.env, now }, notes)
    log({
      type: 'factory.passed',
      pass,
      queued,
      answered,
      ...(waiting ? { waiting } : {}),
      ...(notes.length ? { notes: [...new Set(notes)] } : {}),
      ...(news.length ? { left: news } : {}),
    })
  }

  /** Collect integrated work for review once nothing is moving the branch. */
  const publishIntegration = () => {
    const current = policySummary(store, root, clock.now()).policy
    if (current?.until !== 'integrated' || active.size) return
    const count = listRuns(store, { repo: root }).filter(
      (run) => run.integrated?.branch === current.integration,
    ).length
    if (!count || count === integrated) return
    integrated = count
    try {
      pull = integrationPullRequest(root, store, io, current) ?? pull
    } catch (error) {
      notes.push(causeOf(error))
    }
  }

  const tell = async (retry: boolean, now: number) => {
    const { policy } = policySummary(store, root, now)
    const busy = busySlugs()
    const runs = openRuns(store, root).filter(({ slug }) => !busy.has(slug))
    const { escalated, due } = parkedRuns(io, store, root, runs, retry, notes)
    for (const { slug, kind, message, next } of escalated)
      say(`Parked ${slug} (${kind}): ${message} Next: ${next}`)
    // A service can come back in a moment, and then there was nothing to tell.
    const brief = paused?.kind === 'service' && now - Date.parse(paused.since) < every
    await tellNotices(
      { root, store, io },
      {
        ...{ now, retry, notes, parked: due },
        known: {
          policy: [
            ...policyNotices({ root, store }, now),
            ...(policy ? rehearsalNotices({ root, store, env: io.env }, policy) : []),
          ],
          paused: [
            ...(brief ? [] : pauseNotices(paused)),
            ...hostNotices,
            ...heldNotices(listRuns(store, { repo: root })),
            ...authorNotices(waits.left, policy?.id ?? ''),
            ...differentNotices(root, store),
          ],
          review: reviewNotices({ root, store }, waits.merges),
          // Without a look at the queue nobody knows, so what was known stays.
          ...(empty === undefined ? {} : { empty: empty ? [emptyNotice] : [] }),
          ...(goalStops ? { goal: goalNotices(goalStops) } : {}),
        },
      },
    )
  }

  const interrupted = () => requestStop(store, root)
  const claim = claimFactory(store, root, () => {
    // Before the record says that it runs: whoever reads that may interrupt it at once.
    process.once('SIGINT', interrupted)
    process.once('SIGTERM', interrupted)
    saveFactory(store, root, {
      phase: 'running',
      started,
      ...(pull ? { integrationPullRequest: pull } : {}),
    })
    publish(next)
  })
  try {
    log({ type: 'factory.watch-started', interval, parallel, pid: process.pid })
    if (claim.replaced) say(`Replaced the stale watch started at ${claim.replaced}.`)
    say(
      `Watching ${pinned ? 'the queue' : 'what the policy names'} every ${interval} minutes. End it with wl factory stop.`,
    )
    for (;;) {
      const ended = settled
      settled = false
      const now = clock.now()
      closing ??= ending()
      const due = !closing && now >= next
      if (due) {
        await open(now)
        next = clock.now() + every
      }
      try {
        // What just ended can be what another item waited for.
        if (ended && !due && !closing && waits.left.length && queue.length)
          offer(authorized().current)
        if (!closing) await fill(now)
      } catch (error) {
        // Settings can be unreadable for a moment while the person edits them.
        jobs = []
        notes.push(`${causeOf(error)} The next pass tries again.`)
      }
      if (closing) jobs = []
      publishIntegration()
      await tell(due, now)
      if (paused?.since !== announcedPause?.since || !samePause(paused, announcedPause)) {
        if (announcedPause) log({ type: 'factory.unpaused', since: announcedPause.since })
        if (paused) {
          log({ type: 'factory.paused', pause: paused })
          say(pauseLine(paused))
        } else
          say(`It takes new work again, after the pause that began at ${announcedPause?.since}.`)
        announcedPause = paused
      }
      if (closing && !active.size) break
      if (waiting) next = Math.min(next, nextUtcDay(now))
      // Once that moment passed, the run that tries again says how it is, and no pass has to hurry.
      const until = paused?.until ? Date.parse(paused.until) : 0
      if (until > clock.now()) next = Math.min(next, until)
      if (waiting !== announced && waiting) say(waiting)
      announced = waiting
      publish(closing ? undefined : next)
      const wake = () =>
        settled ||
        (!closing &&
          (readFactory(store, root)?.phase !== 'running' ||
            !policySummary(store, root, clock.now()).active))
      await clock.sleep(closing ? clock.now() + every : next, wake)
    }
    return EXIT.ok
  } finally {
    // The queue stays held until every run this watch started has recorded where it stopped.
    await Promise.all(working)
    process.removeListener('SIGINT', interrupted)
    process.removeListener('SIGTERM', interrupted)
    const { reason, message } = closing ?? {
      reason: undefined,
      message: 'The watch ended unexpectedly.',
    }
    waiting = undefined
    publish()
    keepProofs({ root, store, env: io.env, now: clock.now() }, notes)
    saveFactory(store, root, {
      phase: 'stopped',
      started,
      ...(reason ? { reason } : {}),
      message,
      ...(pull ? { integrationPullRequest: pull } : {}),
      ...(notes.length ? { notes: [...new Set(notes)] } : {}),
    })
    log({ type: 'factory.watch-ended', reason: reason ?? 'unexpected', message })
    claim.release()
    printFactory(io, factoryReportFor(root, store, io, Date.parse(started)), options.json)
  }
}
