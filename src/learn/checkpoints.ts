// Compute due dates from the recorded merge or the step that reached full exposure.
import { readConfig } from '../check/config.js'
import { settingValues } from '../check/settings.js'
import { checkpointDays } from '../plan/checkpoint-days.js'
import { planFile } from '../plan/document.js'
import { initiativeComplete, sliceRuns } from '../plan/initiative.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'
import type { Checkpoints } from './impact.js'

export const DAY_MS = 24 * 60 * 60 * 1000
const blank = (): Checkpoints => ({ next: null, waitingForExposure: false, history: [] })

/**
 * The days on which a change is measured: those of its plan, or else those of the repository.
 * Settings that cannot be read give none, because `wl check` is the one that tells it.
 */
export function checkpointPlan(store: string, run: RunState) {
  const name = planFile(run)
  const text = readRunFile(store, run.id, name) ?? ''
  const plan = readPrdFields(parseSpec(text).sections)
  if (plan.checkpoints !== null) return { days: plan.checkpoints, plan, text }
  try {
    const value = settingValues(readConfig(run.repo)).find(
      ({ key }) => key === 'checkpoints',
    )?.value
    return { days: checkpointDays(String(value ?? 'none')) ?? [], plan, text }
  } catch {
    // Checking a project's configuration is the check command's job.
    return { days: [], plan, text }
  }
}

/**
 * The moment from which the days count. With a rollout it is when everybody has the change, and
 * null until then or while its flag is somewhere else.
 */
export function checkpointAnchor(
  run: RunState,
  runs: readonly RunState[],
  hasRollout: boolean,
): string | null {
  if (hasRollout || run.rollout) {
    if (run.rollout?.exposure.percent !== 100 || run.rollout.drift || run.rollout.pending)
      return null
    const step = run.rollout.steps.at(-1)
    return step?.exposure.percent === 100 ? step.at : null
  }
  if (run.merge) return run.merge.at
  if (run.outside?.since) return new Date(run.outside.since).toISOString()
  if (run.kind === 'initiative' && initiativeComplete(run, runs))
    return (
      sliceRuns(run, runs)
        .flatMap(({ run }) => (run?.merge ? [run.merge.at] : []))
        .sort((a, b) => Date.parse(a) - Date.parse(b))
        .at(-1) ?? null
    )
  return null
}

/** Which day comes next and whether it can be read now. The days wait for full exposure. */
export function checkpointProgress(
  store: string,
  run: RunState,
  runs: readonly RunState[],
  now = Date.now(),
): Checkpoints | undefined {
  // Nothing was agreed to be measured yet, whatever the repository sets for every plan.
  if (run.outside && !run.outside.hash) return undefined
  // An initiative with scopes is measured in each of them.
  const reached =
    run.merge || run.outside || (run.kind === 'initiative' && initiativeComplete(run, runs))
  if (run.scopes || !reached) return run.checkpoints
  const { days, plan } = checkpointPlan(store, run)
  if (!days.length || run.learned) return run.checkpoints
  const history = run.checkpoints?.history ?? []
  const anchor = checkpointAnchor(run, runs, Boolean(plan.rollout))
  if (!anchor) return { ...blank(), history, waitingForExposure: true }
  const done = new Set(
    history.filter((check) => check.anchor === anchor && check.decision).map(({ day }) => day),
  )
  const day = days.find((day) => !done.has(day))
  const when = Date.parse(anchor) + (day ?? 0) * DAY_MS
  const next =
    day !== undefined && when > 0 && when <= 8.64e15
      ? { day, due: new Date(when).toISOString(), ready: now >= when }
      : null
  return { next, history, waitingForExposure: false }
}

/** What a day measures: from the end of the one before, so that no hour counts twice. */
export function checkpointWindow(
  anchor: string,
  next: NonNullable<Checkpoints['next']>,
  history: Checkpoints['history'],
) {
  const prior = history.filter((check) => check.anchor === anchor && check.day < next.day).at(-1)
  return { start: prior?.window.end ?? anchor, end: next.due }
}

/**
 * The time before a change that is as long as its first reading, for a baseline that nobody read in
 * time (#591).
 */
export function pastWindow(
  store: string,
  run: RunState,
): { past?: boolean; window?: { start: string; end: string } } {
  const anchor = checkpointAnchor(run, [], false) ?? run.merge?.at ?? run.outside?.since
  if (!anchor) return {}
  const days = checkpointPlan(store, run).days[0] ?? 7
  const start = new Date(Date.parse(anchor) - days * DAY_MS).toISOString()
  return { past: true, window: { start, end: anchor } }
}

/** The window of the day that can be read now, or nothing when none is due. */
export function activeWindow(store: string, run: RunState, runs: readonly RunState[]) {
  const progress = checkpointProgress(store, run, runs)
  const next = progress?.next
  const anchor = checkpointAnchor(run, runs, Boolean(checkpointPlan(store, run).plan.rollout))
  return next?.ready && anchor
    ? {
        period: `${anchor}:D+${next.day}`,
        window: checkpointWindow(anchor, next, progress?.history ?? []),
      }
    : {}
}

/**
 * Each run with its progress. It is worked out when it is read and never stored, because it changes
 * with the clock.
 */
export function addCheckpointProgress(store: string, runs: RunState[]): RunState[] {
  const now = Date.now()
  return runs.map((run) => {
    const checkpoints = checkpointProgress(store, run, runs, now)
    return checkpoints ? { ...run, checkpoints } : run
  })
}

/** One that is late says by how much, because its reading covers another moment than planned. */
function lateness(due: string, now = Date.now()): string {
  const day = due.slice(0, 10)
  const late = Math.floor((now - Date.parse(due)) / DAY_MS)
  return late < 1 ? `is due ${day}` : `was due ${day}, ${late} ${late === 1 ? 'day' : 'days'} ago`
}

/** The next day in words, or null when nothing is left to measure. */
export function checkpointStanding(progress: Checkpoints | undefined): string | null {
  if (progress?.waitingForExposure)
    return 'Waiting for an observed or declared step at full exposure.'
  if (progress?.next) return `Checkpoint D+${progress.next.day} ${lateness(progress.next.due)}.`
  return null
}
