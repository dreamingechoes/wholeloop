// When a change reached people, which is what makes an error new, and the files that it touched.
import type { MetricScope } from '../metrics/plan.js'
import { ownerOf, sliceRuns } from '../plan/initiative.js'
import { releasePlan } from '../release/launch.js'
import { changedFiles } from '../shared/git.js'
import type { RunEvent } from '../state/events.js'
import { listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'

/**
 * When the first step with any exposure was prepared, because the person changes the flag between
 * that moment and the reading that confirms it. A later return to 0% does not make its errors old.
 */
export function firstExposure(history: readonly RunEvent[]): string | null {
  const updates = history.filter((event) => event.type === 'rollout.updated')
  const step = updates
    .at(-1)
    ?.rollout.steps.find(({ exposure: { percent } }) => percent !== null && percent > 0)
  if (!step) return null
  const prepared = updates.find(({ rollout }) => rollout.pending?.id === step.id)
  // Nobody prepared a step that was adopted, so it began after the last reading of 0%.
  const before = updates.filter(
    ({ at, rollout }) => at < step.at && !rollout.drift && rollout.exposure.percent === 0,
  )
  return (prepared ?? before.at(-1))?.at ?? step.at
}

/**
 * Since when a change is with people, its last commit and the files of its merges. The moment is
 * null while nobody has it.
 */
export function reached(scope: MetricScope) {
  const { root, store, run } = scope
  const { rollout, inherited } = releasePlan(scope)
  const runs = run.partOf || run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
  const changes = run.kind === 'initiative' ? sliceRuns(run, runs).map((slice) => slice.run) : [run]
  const merges = changes
    .flatMap((change) => change?.merge ?? [])
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const owner = inherited ? (ownerOf(run, runs) ?? run) : run
  return {
    since: rollout
      ? firstExposure(readRun(store, owner.id))
      : (merges[0]?.at ?? run.outside?.since ?? null),
    commit: merges.at(-1)?.commit ?? null,
    files: () => [...new Set(merges.flatMap(({ commit }) => changedFiles(root, commit) ?? []))],
  }
}
