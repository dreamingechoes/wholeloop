// What a watch may still do: whether it goes on, and which part of the day's allowance a job can use.

import { activeOn, activePolicy, budgetProblem, type Policy, usageFor } from '../policy/policy.js'
import { nextUtcDay } from '../shared/clock.js'
import { startsOwnWork } from '../signals/grant.js'
import { readFactory } from '../state/factory.js'
import { findRun } from '../state/runs.js'
import { cause as causeOf, type Share, spentSince } from './pass.js'
import { taskBindings } from './queue.js'
import { type Ending, iso, type Job, type Watch } from './watch-state.js'

/** A new grant replaces the limits without a restart. Only what is here ends the watch. */
export function ending({ store, root, io, clock, pinned }: Watch): Ending | undefined {
  if (readFactory(store, root)?.phase !== 'running')
    return { reason: 'requested', message: 'Intake stopped at the person’s request.' }
  const updated = io.updated?.()
  if (updated) return { reason: 'updated', message: updated }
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

/** Why nothing more can start today, or undefined. */
export function spentDay({ store, io }: Watch, current: Policy, now: number) {
  const limit = budgetProblem(current, usageFor(current, store, io.env, undefined, now), true)
  return limit ? `${limit} Work resumes at ${iso(nextUtcDay(now))}.` : undefined
}

/** The part of the day's allowance a job may use, or null while there is none for it. */
export function allowance(
  { store, root, io, active }: Watch,
  job: Job,
  current: Policy,
  slots: number,
  now: number,
) {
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
