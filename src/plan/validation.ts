// A check and an approval must judge the same written plan, before any approval request is recorded.

import { appSettings } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { detectAppStart, detectChecks } from '../check/detect.js'
import { attemptPlanProblems } from '../goal/brief.js'
import { plannedMetrics } from '../metrics/plan.js'
import { signalPlanProblems } from '../signals/proof.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { TEMPLATE_FILE, unansweredSections } from '../templates/sections.js'
import { criterionLines, parseCriterion } from './criteria.js'
import { initiativeProblems, sliceRuns } from './initiative.js'
import { hasPrd, PRD_DRAFT_HASH, prdProblems } from './prd.js'
import { hasScopes, readPrdFields } from './prd-fields.js'
import { revisionProblems } from './revise-initiative.js'
import { scopePlans, scopeProblems } from './scopes.js'
import { approvalProblems, parseSpec, type Spec } from './spec.js'

/** A broken config counts as no checks; wl check explains the config problem. */
function hasChecks(root: string): boolean {
  try {
    return detectChecks(root).checks.length > 0
  } catch {
    return false
  }
}

/** An app criterion needs an app to start, so its spec waits until the repository declares one. */
function appProblems(root: string, spec: Spec): string[] {
  const lines = criterionLines(spec.sections.get('Acceptance criteria') ?? '')
  const numbers = lines.flatMap((line, index) =>
    parseCriterion(line)?.checks.some((check) => check.kind === 'app') ? [index + 1] : [],
  )
  if (!numbers.length) return []
  let declared = false
  try {
    declared = appSettings(readConfig(root)) !== null
  } catch {
    // A broken config is reported by wl check; it cannot start an app either.
  }
  if (declared) return []
  const proposed = detectAppStart(root)
  return [
    `Acceptance ${numbers.length === 1 ? `criterion ${numbers[0]} is` : `criteria ${numbers.join(', ')} are`} checked by app command, but this repository has no app-start. Ask the person how the app starts on $PORT, then run wl config set app-start "${proposed ?? '<command>'}".`,
  ]
}

/** Whoever reads the spec of a fix alone has to find the change and the error that it answers. */
function repairProblems({ repairs }: RunState, spec: Spec): string[] {
  if (!repairs) return []
  const text = [...spec.sections.values()].join('\n')
  const missing = [repairs.slug, repairs.error.id].filter((name) => !text.includes(name))
  return missing.length
    ? [
        `Name ${missing.join(' and ')} in the Context: this fix repairs ${repairs.slug}, where error ${repairs.error.id} appeared.`,
      ]
    : []
}

/**
 * Every reason why the spec of a change cannot be approved, for the check and for the approval, so
 * that both say the same.
 */
export function changeApprovalProblems(root: string, store: string, run: RunState, spec: Spec) {
  const problems = [
    ...approvalProblems(spec, hasChecks(root)),
    // The copy the plan started with, so an edit of the original changes only later plans.
    ...unansweredSections('spec', readRunFile(store, run.id, TEMPLATE_FILE), spec),
    ...appProblems(root, spec),
    ...repairProblems(run, spec),
    ...signalPlanProblems(run, spec),
    ...attemptPlanProblems(store, run, spec),
  ]
  if (run.partOf) {
    const own = readPrdFields(spec.sections).rollout
    const prd = parseSpec(readRunFile(store, run.partOf.run, 'initiative.md') ?? '')
    const scope = scopePlans(prd).find(({ scope: { flag } }) => flag && flag === own?.flag)?.scope
    if (own && (scope || own.flag === readPrdFields(prd.sections).rollout?.flag))
      problems.push(
        `${scope ? `Scope ${scope.slug}` : `Initiative ${run.partOf.slug}`} owns the rollout of ${own.flag}. Remove the Rollout section because this slice inherits it.`,
      )
  }
  if (!problems.length) problems.push(...plannedMetrics({ root, store, run }, spec).problems)
  return problems
}

/**
 * Every reason why an initiative cannot be approved, also one that was approved before and has
 * slices on their way.
 */
export function initiativeApprovalProblems(root: string, store: string, run: RunState, spec: Spec) {
  const runs = listRuns(store, { repo: root })
  // Its own slices may already exist when an approved initiative is changed and approved again.
  const taken = new Set(
    runs
      .filter((other) => other.partOf?.run !== run.id && other.scopeOf?.run !== run.id)
      .map((other) => other.slug),
  )
  const own = run.slices ? sliceRuns(run, runs) : []
  const revision = run.slices
    ? {
        slug: run.slug,
        dropped: new Set(
          own.filter(({ run }) => run?.phase === 'dropped').map(({ slice }) => slice.slug),
        ),
        started: new Set(
          own
            .filter(({ run }) => run && (run.merge || !['dropped', 'closed'].includes(run.phase)))
            .map(({ slice }) => slice.slug),
        ),
      }
    : undefined
  const scoped = hasScopes(spec.sections)
  const template = readRunFile(store, run.id, TEMPLATE_FILE)
  const { slices, problems } = initiativeProblems(spec, taken, revision, scoped)
  if (scoped || readRunFile(store, run.id, PRD_DRAFT_HASH) || hasPrd(spec))
    problems.push(...prdProblems(spec, slices, template))
  problems.push(...unansweredSections('prd', template, spec))
  problems.push(
    ...scopeProblems(spec, slices, { taken, dropped: revision?.dropped ?? new Set<string>() }),
  )
  const scopes = scopePlans(spec).map(({ scope }) => scope)
  if (!problems.length && run.slices) problems.push(...revisionProblems(run, slices, runs, scopes))
  return { runs, slices, scopes, problems }
}

/** All the reasons in one message, because correcting them one at a time costs a turn each. */
export const approvalProblemMessage = (file: 'spec' | 'initiative', problems: string[]) =>
  `The ${file} cannot be approved yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`
