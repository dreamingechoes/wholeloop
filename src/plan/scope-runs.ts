// Each approval of an initiative records its scopes, every one in a run of its own. Doing it again
// changes nothing, so an approval that was interrupted is finished by approving once more.
import { startingRollout } from '../rollout/state.js'
import type { Scope, Slice } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, newRunId, readRun, readRunFile, writeRunFile } from '../state/store.js'
import { scopeRuns, sliceRuns } from './initiative.js'
import { readPrdFields } from './prd-fields.js'
import { type ScopePlan, scopePlans, scopePrd } from './scopes.js'
import type { Spec } from './spec.js'

function lastApproval(store: string, run: string) {
  const event = readRun(store, run)
    .filter(({ type }) => type === 'scope.approved')
    .at(-1)
  return event?.type === 'scope.approved' ? { scope: event.scope, slices: event.slices } : null
}

/** Record what the person approved for a scope, when that is not what it already has. */
function recordScope(
  store: string,
  root: string,
  run: string,
  plan: ScopePlan,
  slices: Slice[],
  spec: Spec,
) {
  const text = scopePrd(plan, spec)
  const approved: { scope: Scope; slices: Slice[] } = { scope: plan.scope, slices }
  if (
    readRunFile(store, run, 'initiative.md') === text &&
    JSON.stringify(lastApproval(store, run)) === JSON.stringify(approved)
  )
    return
  writeRunFile(store, run, 'initiative.md', text)
  appendEvent(store, run, root, { type: 'scope.approved', ...approved })
}

/** `before` is the initiative as it was, so a scope the person dropped stays dropped. */
export function recordScopes(store: string, root: string, before: RunState, spec: Spec): void {
  const all = () => listRuns(store, { repo: root })
  const initiative = all().find(({ id }) => id === before.id)
  if (!initiative || (!initiative.scopes && !before.scopes)) return
  const known = new Set(before.scopes?.map(({ slug }) => slug))
  const plans = scopePlans(spec)
  for (const { scope, run } of scopeRuns(initiative, all())) {
    const plan = plans.find((candidate) => candidate.scope.slug === scope.slug)
    if (!plan || (run?.phase === 'dropped' && known.has(scope.slug))) continue
    const id = run && run.phase !== 'dropped' ? run.id : newRunId(scope.slug)
    if (id !== run?.id)
      appendEvent(store, id, root, {
        type: 'scope.started',
        slug: scope.slug,
        initiative: { run: initiative.id, slug: initiative.slug },
      })
    const slices = initiative.slices?.filter((slice) => slice.scope === scope.slug) ?? []
    recordScope(store, root, id, plan, slices, spec)
  }
  const listed = new Set(initiative.scopes?.map(({ slug }) => slug))
  for (const run of all())
    if (run.scopeOf?.run === initiative.id && !listed.has(run.slug) && run.phase !== 'dropped')
      appendEvent(store, run.id, root, {
        type: 'run.dropped',
        reason: `No longer a scope of ${initiative.slug}`,
      })
  startRollouts(store, root, initiative, readPrdFields(spec.sections).rollout?.flag, all())
}

/**
 * wl release opens the rollout of a slice's owner at the first merge. When the owner is newer than
 * that merge, nothing else would offer its rollout.
 */
function startRollouts(
  store: string,
  root: string,
  initiative: RunState,
  flag: string | undefined,
  runs: readonly RunState[],
) {
  const owners = initiative.scopes
    ? scopeRuns(initiative, runs).flatMap(({ scope, run }) =>
        run && run.phase !== 'dropped' && scope.flag ? [{ run, flag: scope.flag }] : [],
      )
    : flag
      ? [{ run: initiative, flag }]
      : []
  for (const { run, flag } of owners)
    if (!run.rollout && sliceRuns(run, runs).some((slice) => slice.run?.merge))
      appendEvent(store, run.id, root, {
        type: 'rollout.updated',
        rollout: startingRollout(flag),
      })
}
