// A passing test is evidence for a fix or feature only if it needs the production change.
import { isAbsolute, relative } from 'node:path'
import { readConfig, testPaths, testSensitivity } from '../check/config.js'
import { type CheckOutcome, type CheckReport, checkPassed, type RunOptions } from '../check/run.js'
import { matchesTestPath } from '../check/test-paths.js'
import { findTest, testResults } from '../check/tests.js'
import type { Value } from '../contracts/schema.js'
import type { sensitivityResult } from '../contracts/shared.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import type { CriterionResult } from '../state/events.js'
import type { RunContext } from './context.js'
import {
  changedTestFiles,
  filesNamingTest,
  type TrialResult,
  trialOnBase,
} from './sensitivity-trial.js'

type Proof = Value<typeof sensitivityResult>

const skipped = (test: string, reason: string, check?: CheckOutcome): Proof => ({
  test,
  status: 'not tried',
  reason,
  ...(check ? { check: check.name, change: 'passed' } : {}),
})

// A reporter may include a file path; otherwise only a unique test-name occurrence among
// configured test files can identify which test file ran. Ambiguous names prove nothing here.
function testFileProblem(
  root: string,
  work: string,
  tree: string,
  patterns: string[],
  changed: string[],
  existing: boolean,
  check: CheckOutcome,
  name: string,
): string | null {
  const reported = [...testResults(check.output ?? '').keys()].flatMap((full) => {
    const parts = full.split(/\s+[>›]\s+|::/)
    if (parts.length < 2 || (full !== name && parts.at(-1)?.trim() !== name)) return []
    const first = parts[0] ?? ''
    const file = (isAbsolute(first) ? relative(work, first) : first).replace(/^\.\//, '')
    return matchesTestPath(file, patterns) ? [file] : []
  })
  const files = reported.length
    ? reported
    : filesNamingTest(root, tree, name).filter((path) => matchesTestPath(path, patterns))
  const unique = [...new Set(files)]
  if (!unique.length) return 'no configured test file names this test'
  if (unique.length > 1) return 'the test name is ambiguous among configured test files'
  return existing || changed.includes(unique[0] ?? '') ? null : 'the named test file did not change'
}

function proofFromTrial(
  test: string,
  check: CheckOutcome,
  trial: TrialResult,
  existing: boolean,
  explained: boolean,
): Proof {
  if ('reason' in trial) return skipped(test, trial.reason, check)
  const outcome = trial.outcome
  const results = testResults(outcome.output ?? '')
  const base = findTest(results, test)
  if (outcome.timedOut) return skipped(test, 'the base check timed out', check)
  if (!results.size) return skipped(test, 'the base check does not list readable test names', check)
  const common = {
    test,
    check: check.name,
    change: 'passed' as const,
    base: base ?? ('not reported' as const),
  }
  if (base === 'failed') return { ...common, status: 'sensitive' }
  if (!checkPassed(outcome) && !explained)
    return { ...common, status: 'not tried', reason: 'the base check failed for another reason' }
  if (base === 'passed') return { ...common, status: existing ? 'kept' : 'insensitive' }
  if (!base)
    return {
      ...common,
      status: 'not tried',
      reason: 'the base check did not report this test by name',
    }
  return { ...common, status: 'sensitive' }
}

export function sensitivityEvidence(proof: Proof): string {
  const test = `test "${proof.test}"`
  if (proof.status === 'not tried') return `${test} sensitivity not tried: ${proof.reason}`
  if (proof.status === 'kept') return `${test} passes with and without the change`
  if (proof.status === 'insensitive')
    return `${test} passes without the change; exercise what changed`
  return `${test} ${proof.base === 'failed' ? 'fails' : 'does not pass'} without the change, passes with it`
}

export async function verifySensitivity(
  context: RunContext,
  specText: string,
  tree: string,
  report: CheckReport,
  criteria: CriterionResult[],
  options: RunOptions,
  rewritten: string[],
): Promise<{ criteria: CriterionResult[]; problem?: string }> {
  const { root, work, run } = context
  if (!report.passed || criteria.some(({ status }) => status === 'failed')) return { criteria }
  const testsByCriterion = criterionLines(
    parseSpec(specText).sections.get('Acceptance criteria') ?? '',
  ).map((line) =>
    (parseCriterion(line)?.checks ?? []).flatMap((check) =>
      check.kind === 'test' ? [check.name] : [],
    ),
  )
  if (!testsByCriterion.some((tests) => tests.length)) return { criteria }
  const config = readConfig(work)
  const mode = testSensitivity(config)
  const applicable = run.workType === 'fix' || run.workType === 'feat'
  const patterns = testPaths(config)
  const base = run.base
  let skip =
    mode === 'off'
      ? 'test-sensitivity is off'
      : !applicable
        ? `the spec type is ${run.workType ?? 'unknown'}`
        : !base
          ? 'the build has no recorded base'
          : null
  let changed: string[] = []
  if (!skip && rewritten.some((path) => matchesTestPath(path, patterns)))
    skip = 'the checks rewrote test files, so the trial cannot pin the test that ran'
  if (!skip && base) {
    try {
      changed = changedTestFiles(root, base, tree).filter((path) => matchesTestPath(path, patterns))
    } catch {
      skip = 'the changed test files could not be read from the recorded base'
    }
  }
  const proofs = new Map<string, Proof>()
  const groups = new Map<CheckOutcome, { name: string; existing: boolean }[]>()
  for (const name of new Set(testsByCriterion.flat())) {
    const check = report.checks.find(
      (check) => findTest(testResults(check.output ?? ''), name) === 'passed',
    )
    if (skip) proofs.set(name, skipped(name, skip, check))
    else if (!check) proofs.set(name, skipped(name, 'the check did not report this test as passed'))
    else if (base) {
      try {
        const existing = filesNamingTest(root, base, name).some((path) =>
          matchesTestPath(path, patterns),
        )
        const problem = testFileProblem(root, work, tree, patterns, changed, existing, check, name)
        if (problem) {
          proofs.set(name, skipped(name, problem, check))
          continue
        }
        const group = groups.get(check) ?? []
        group.push({ name, existing })
        groups.set(check, group)
      } catch {
        proofs.set(name, skipped(name, 'the test source file could not be read', check))
      }
    }
  }
  if (base) {
    for (const [check, tests] of groups) {
      const trial = await trialOnBase(root, base, tree, changed, check, options)
      // A runner can fail because one criterion test needs the change while still giving
      // reliable results for the guards in the same execution.
      const explained =
        'outcome' in trial &&
        tests.some(
          ({ name }) => findTest(testResults(trial.outcome.output ?? ''), name) === 'failed',
        )
      for (const { name, existing } of tests)
        proofs.set(name, proofFromTrial(name, check, trial, existing, explained))
    }
  }
  const results: CriterionResult[] = []
  for (const [index, result] of criteria.entries()) {
    const sensitivity = (testsByCriterion[index] ?? []).flatMap((name) => {
      const proof = proofs.get(name)
      return proof ? [proof] : []
    })
    if (!sensitivity.length) {
      results.push(result)
      continue
    }
    const status =
      mode === 'required' && applicable
        ? sensitivity.some((proof) => proof.status === 'insensitive')
          ? 'failed'
          : sensitivity.some((proof) => proof.status === 'not tried') && result.status === 'passed'
            ? 'unverified'
            : result.status
        : result.status
    results.push({
      ...result,
      status,
      sensitivity,
      evidence: [result.evidence, ...sensitivity.map(sensitivityEvidence)].join('; '),
    })
  }
  const tried = [...proofs.values()]
  // The missing proof belongs to the spec as a whole; a passing guard remains verified.
  const problem =
    mode === 'required' &&
    applicable &&
    tried.length > 0 &&
    !tried.some(({ status }) => status === 'sensitive')
      ? 'A fix or feature needs a criterion test that fails without the change.'
      : undefined
  return { criteria: results, ...(problem ? { problem } : {}) }
}
