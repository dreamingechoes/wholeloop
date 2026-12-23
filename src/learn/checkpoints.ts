// Compute due dates from the recorded merge or the step that reached full exposure.
import { readConfig, settingValues } from '../check/config.js'
import { checkpointDays } from '../plan/checkpoint-days.js'
import { initiativeComplete, sliceRuns } from '../plan/initiative.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import type { RunState } from '../state/project.js'
import { readRunFile } from '../state/store.js'
import type { Checkpoints } from './impact.js'

export const DAY_MS = 24 * 60 * 60 * 1000
const blank = (): Checkpoints => ({ next: null, waitingForExposure: false, history: [] })

export function checkpointPlan(store: string, run: RunState) {
  const name = run.kind === 'initiative' ? 'initiative.md' : 'spec.md'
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
  if (run.kind === 'initiative' && initiativeComplete(run, runs))
    return (
      sliceRuns(run, runs)
        .flatMap(({ run }) => (run?.merge ? [run.merge.at] : []))
        .sort((a, b) => Date.parse(a) - Date.parse(b))
        .at(-1) ?? null
    )
  return null
}

export function checkpointProgress(
  store: string,
  run: RunState,
  runs: readonly RunState[],
  now = Date.now(),
): Checkpoints | undefined {
  // An initiative with scopes is measured in each of them.
  if (run.scopes || (!run.merge && !(run.kind === 'initiative' && initiativeComplete(run, runs))))
    return run.checkpoints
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

export function checkpointWindow(
  anchor: string,
  next: NonNullable<Checkpoints['next']>,
  history: Checkpoints['history'],
) {
  const prior = history.filter((check) => check.anchor === anchor && check.day < next.day).at(-1)
  return { start: prior?.window.end ?? anchor, end: next.due }
}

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

export function addCheckpointProgress(store: string, runs: RunState[]): RunState[] {
  const now = Date.now()
  return runs.map((run) => {
    const checkpoints = checkpointProgress(store, run, runs, now)
    return checkpoints ? { ...run, checkpoints } : run
  })
}

export function checkpointStanding(progress: Checkpoints | undefined): string | null {
  if (progress?.waitingForExposure)
    return 'Waiting for an observed or declared step at full exposure.'
  if (progress?.next)
    return `Checkpoint D+${progress.next.day} is due ${progress.next.due.slice(0, 10)}.`
  return null
}
