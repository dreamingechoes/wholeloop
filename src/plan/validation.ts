// A check and an approval must judge the same written plan, before any approval request is recorded.
import { detectChecks } from '../check/detect.js'
import { plannedMetrics } from '../metrics/plan.js'
import type { RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { initiativeProblems, sliceRuns } from './initiative.js'
import { hasPrd, PRD_DRAFT_HASH, prdProblems } from './prd.js'
import { readPrdFields } from './prd-fields.js'
import { revisionProblems } from './revise-initiative.js'
import { approvalProblems, parseSpec, type Spec } from './spec.js'

/** A broken config counts as no checks; wl check explains the config problem. */
function hasChecks(root: string): boolean {
  try {
    return detectChecks(root).checks.length > 0
  } catch {
    return false
  }
}

export function changeApprovalProblems(root: string, store: string, run: RunState, spec: Spec) {
  const problems = approvalProblems(spec, hasChecks(root))
  if (run.partOf) {
    const own = readPrdFields(spec.sections).rollout
    const parent = readPrdFields(
      parseSpec(readRunFile(store, run.partOf.run, 'initiative.md') ?? '').sections,
    ).rollout
    if (own && own.flag === parent?.flag)
      problems.push(
        `Initiative ${run.partOf.slug} owns the rollout of ${own.flag}. Remove the Rollout section because this slice inherits it.`,
      )
  }
  if (!problems.length) problems.push(...plannedMetrics({ root, store, run }, spec).problems)
  return problems
}

export function initiativeApprovalProblems(root: string, store: string, run: RunState, spec: Spec) {
  const runs = listRuns(store, { repo: root })
  // Its own slices may already exist when an approved initiative is changed and approved again.
  const taken = new Set(
    runs.filter((other) => other.partOf?.run !== run.id).map((other) => other.slug),
  )
  const own = run.slices ? sliceRuns(run, runs).flatMap(({ run }) => run ?? []) : []
  const revision = run.slices
    ? {
        slug: run.slug,
        dropped: new Set(
          own
            .filter((slice) => slice.phase === 'dropped')
            .map((slice) => slice.sliceSlug ?? slice.slug),
        ),
        started: new Set(
          own
            .filter((slice) => slice.merge || !['dropped', 'closed'].includes(slice.phase))
            .map((slice) => slice.sliceSlug ?? slice.slug),
        ),
      }
    : undefined
  const { slices, problems } = initiativeProblems(spec, taken, revision)
  if (readRunFile(store, run.id, PRD_DRAFT_HASH) || hasPrd(spec))
    problems.push(...prdProblems(spec, slices))
  if (!problems.length && run.slices) problems.push(...revisionProblems(run, slices, runs))
  return { runs, slices, problems }
}

export const approvalProblemMessage = (file: 'spec' | 'initiative', problems: string[]) =>
  `The ${file} cannot be approved yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`
