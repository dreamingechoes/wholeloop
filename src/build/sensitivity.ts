// A passing test or app command is evidence for a fix or feature only if it needs the production
// change.
import { basename, isAbsolute, relative } from 'node:path'
import { testPaths, testSensitivity } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'
import {
  type CheckOutcome,
  type CheckReport,
  checkPassed,
  type RunOptions,
  testsOf,
} from '../check/run.js'
import { failureCause } from '../check/summary.js'
import { matchesTestPath } from '../check/test-paths.js'
import { testSource } from '../check/test-source.js'
import { findTest, functionName, lastPart, namesTest } from '../check/tests.js'
import type { Value } from '../contracts/schema.js'
import type { appSensitivityResult, sensitivityResult } from '../contracts/shared.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import { UNPROVEN } from '../signals/proof.js'
import type { CriterionResult } from '../state/events.js'
import { type Altered, incomparable } from './altered.js'
import { startApp } from './app.js'
import type { RunContext } from './context.js'
import {
  appFor,
  appUnavailable,
  commandEnv,
  quoted,
  runAppCommand,
  type VerifyOptions,
} from './criteria.js'
import {
  changedTestFiles,
  fileAt,
  filesNamingTest,
  onBase,
  type TrialResult,
  trialOnBase,
} from './sensitivity-trial.js'

type Proof = Value<typeof sensitivityResult>
type AppProof = Value<typeof appSensitivityResult>

const skipped = (test: string, reason: string, check?: CheckOutcome): Proof => ({
  test,
  status: 'not tried',
  reason,
  ...(check ? { check: check.name, change: 'passed' } : {}),
})

/** How a file can write a test. Where it is a function, it has that name and not the words of the criterion. */
const writtenNames = (check: CheckOutcome, name: string) => [
  ...new Set([
    name,
    ...[...testsOf(check).keys()]
      .filter((full) => namesTest(full, name))
      .flatMap((full) => functionName(full) ?? []),
  ]),
]

// A reporter may include a file path; otherwise only a unique test-name occurrence among
// configured test files can identify which test file ran. Ambiguous names prove nothing here.
function testFile(
  root: string,
  work: string,
  tree: string,
  patterns: string[],
  changed: string[],
  existing: boolean,
  check: CheckOutcome,
  name: string,
): { file: string } | { problem: string } {
  const reported = [...testsOf(check).keys()].flatMap((full) => {
    const parts = full.split(/\s+[>›]\s+|::/)
    if (parts.length < 2 || (full !== name && !namesTest(full, name))) return []
    const first = parts[0] ?? ''
    const file = (isAbsolute(first) ? relative(work, first) : first).replace(/^\.\//, '')
    return matchesTestPath(file, patterns) ? [file] : []
  })
  const naming = reported.length ? [] : filesNamingTest(root, tree, writtenNames(check, name))
  const files = reported.length
    ? reported
    : naming.filter((path) => matchesTestPath(path, patterns))
  const unique = [...new Set(files)]
  const [file, another] = unique
  if (!file) {
    // Some tools join the name of a group to the one of the test. One new file can only be tried whole.
    const own = changed.filter((path) => matchesTestPath(path, patterns))
    if (own.length === 1 && own[0] && !existing && !naming.length) return { file: own[0] }
    return {
      problem: naming.length
        ? `this test is in ${naming.slice(0, 3).join(', ')}, which test-paths does not name, so it cannot be tried apart from the code`
        : 'no configured test file names this test',
    }
  }
  if (another) return { problem: 'the test name is ambiguous among configured test files' }
  return existing || changed.includes(file)
    ? { file }
    : { problem: 'the named test file did not change' }
}

const anotherReason = (outcome: CheckOutcome) => {
  const cause = failureCause(outcome.output ?? '')
  return `the base check failed for another reason${cause ? `: ${cause}` : ''}`
}

const outOfTime = ({ silent, durationMs }: CheckOutcome) =>
  silent
    ? `the base check said nothing for too long and was ended after ${Math.round(durationMs / 1000)}s, so a test may wait there for what only the change has`
    : 'the base check timed out'

interface TriedTest {
  name: string
  /** The base names it already, so it cannot be what the change adds. */
  existing: boolean
  file: string
}

/**
 * Whether the check failed without a word about this test, as when its file cannot be loaded. A
 * runner that stops at the first failure is silent about the rest of the file too, but it names the
 * test that failed.
 */
function silentFailure(root: string, tree: string, trial: TrialResult, test: TriedTest): boolean {
  if (test.existing || 'reason' in trial) return false
  const { outcome } = trial
  const results = testsOf(outcome)
  // A compiler that stops leaves no name at all, and it is the same silence.
  if (outcome.timedOut || checkPassed(outcome) || findTest(results, test.name)) return false
  const source = fileAt(root, tree, test.file)
  return ![...results].some(([full, status]) => {
    const name = lastPart(full)
    return status === 'failed' && !name.endsWith(basename(test.file)) && source.includes(name)
  })
}

/**
 * A file that cannot be loaded without the change proves that its tests need it (#494), once it is
 * known that this file is the cause: the base passes with every other changed test file. Reading the
 * error instead would need a list of what every language and runner says.
 */
async function unloadedProofs(
  tests: TriedTest[],
  sensitive: Set<string>,
  changed: string[],
  check: CheckOutcome,
  silent: (trial: TrialResult, test: TriedTest) => boolean,
  attempt: (files: string[]) => Promise<TrialResult>,
): Promise<Map<string, Proof>> {
  const files = new Set(tests.map(({ file }) => file))
  const others = changed.filter((path) => !files.has(path) && !sensitive.has(path))
  const without = await attempt(others)
  const proofs = new Map<string, Proof>()
  if ('reason' in without || !checkPassed(without.outcome)) {
    const reason =
      'reason' in without
        ? without.reason
        : without.outcome.timedOut
          ? outOfTime(without.outcome)
          : anotherReason(without.outcome)
    for (const { name } of tests) proofs.set(name, skipped(name, reason, check))
    return proofs
  }
  for (const file of files) {
    // With one file the first trial already showed that it fails. Several are told apart one by one.
    const alone = files.size + sensitive.size > 1 ? await attempt([...others, file]) : undefined
    for (const test of tests.filter((test) => test.file === file)) {
      const { name } = test
      proofs.set(
        name,
        !alone || silent(alone, test)
          ? {
              test: name,
              check: check.name,
              change: 'passed',
              base: 'not reported',
              status: 'sensitive',
            }
          : proofFromTrial(name, check, alone, false, false),
      )
    }
  }
  return proofs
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
  const results = testsOf(outcome)
  const base = findTest(results, test)
  if (outcome.timedOut) return skipped(test, outOfTime(outcome), check)
  if (!results.size) return skipped(test, 'the base check does not list readable test names', check)
  if (base === 'unknown')
    return skipped(test, 'the base check ended this test with a word that wl does not know', check)
  const common = {
    test,
    check: check.name,
    change: 'passed' as const,
    base: base ?? ('not reported' as const),
  }
  if (base === 'failed') return { ...common, status: 'sensitive' }
  if (!checkPassed(outcome) && !explained)
    return { ...common, status: 'not tried', reason: anotherReason(outcome) }
  if (base === 'passed') return { ...common, status: existing ? 'kept' : 'insensitive' }
  if (!base)
    return {
      ...common,
      status: 'not tried',
      reason: 'the base check did not report this test by name',
    }
  return { ...common, status: 'sensitive' }
}

/**
 * What that trial proved of a test. When it could not be tried it says why, and never that it is
 * right.
 */
export function sensitivityEvidence(proof: Proof): string {
  const test = `test "${proof.test}"`
  if (proof.status === 'not tried') return `${test} sensitivity not tried: ${proof.reason}`
  if (proof.status === 'kept') return `${test} passes with and without the change`
  if (proof.status === 'insensitive')
    return `${test} passes without the change; exercise what changed`
  if (proof.base === 'not reported') return `${test} cannot load without the change, passes with it`
  return `${test} ${proof.base === 'failed' ? 'fails' : 'does not pass'} without the change, passes with it`
}

/**
 * What the trial without the change proved of a command that asks the app. When it could not be
 * tried it says why, and never that it is right.
 */
export function appSensitivityEvidence(proof: AppProof): string {
  const command = `app command ${quoted(proof.command)}`
  if (proof.status === 'not tried') return `${command} sensitivity not tried: ${proof.reason}`
  if (proof.status === 'kept') return `${command} passes with and without the change`
  return `${command} fails without the change, passes with it`
}

/**
 * Starts the app from the base and runs the passing app commands against it, in spec order. The
 * commands run from the build's worktree, so scripts in the spec's folder are the same on both.
 */
async function appTrial(
  context: RunContext,
  commands: string[],
  base: string,
  tree: string,
  changed: string[],
  report: CheckReport,
  options: VerifyOptions,
): Promise<Map<string, AppProof>> {
  const proofs = new Map<string, AppProof>()
  const settings = appFor(options)
  const unavailable = appUnavailable(report, options)
  if (unavailable || !settings) {
    for (const command of commands)
      proofs.set(command, {
        command,
        status: 'not tried',
        reason: unavailable ?? 'no app-start is set',
      })
    return proofs
  }
  const trial = await onBase(context.root, base, tree, changed, options, async (checkout, env) => {
    const started = await startApp(settings, { cwd: checkout, env: commandEnv(env) })
    if ('reason' in started)
      return { reason: `the app did not start on the base: ${started.reason}` }
    try {
      for (const command of commands) {
        const result = await runAppCommand(command, started.app.url, {
          cwd: context.work,
          env: options.env,
          timeoutMs: options.timeoutMs,
        })
        proofs.set(
          command,
          result.exitCode === 0
            ? { command, status: 'kept', base: 'passed' }
            : result.exitCode === null
              ? { command, status: 'not tried', reason: 'the app command timed out on the base' }
              : { command, status: 'sensitive', base: 'failed' },
        )
      }
      return { done: true as const }
    } finally {
      await started.app.stop()
    }
  })
  if ('reason' in trial)
    for (const command of commands)
      if (!proofs.has(command))
        proofs.set(command, { command, status: 'not tried', reason: trial.reason })
  return proofs
}

/**
 * Try each new test and each command of the app without the change. A fix or a feature whose test
 * passes anyway does not meet its criterion, unless the settings only ask to be told.
 */
export async function verifySensitivity(
  context: RunContext,
  specText: string,
  tree: string,
  report: CheckReport,
  criteria: CriterionResult[],
  options: RunOptions & Pick<VerifyOptions, 'app'>,
  rewritten: string[],
  altered: readonly Altered[] = [],
): Promise<{ criteria: CriterionResult[]; problem?: string }> {
  const { root, work, run } = context
  if (!report.passed || criteria.some(({ status }) => status === 'failed')) return { criteria }
  const checksByCriterion = criterionLines(
    parseSpec(specText).sections.get('Acceptance criteria') ?? '',
  ).map((line) => parseCriterion(line)?.checks ?? [])
  const testsByCriterion = checksByCriterion.map((checks) =>
    checks.flatMap((check) => (check.kind === 'test' ? [check.name] : [])),
  )
  const appsByCriterion = checksByCriterion.map((checks) =>
    checks.flatMap((check) => (check.kind === 'app' ? [check.command] : [])),
  )
  if (![...testsByCriterion, ...appsByCriterion].some((list) => list.length))
    return { criteria, ...(run.signal ? { problem: UNPROVEN } : {}) }
  const config = readConfig(work)
  // Nobody saw the failure of a signal, so no setting lets its correction go without this proof.
  const mode = run.signal ? 'required' : testSensitivity(config)
  const applicable = run.workType === 'fix' || run.workType === 'feat'
  const conventions = conventionsIn(work)
  const patterns = testPaths(config, conventions.tests)
  const base = run.base
  let skip =
    mode === 'off'
      ? 'test-sensitivity is off'
      : !applicable
        ? `the spec type is ${run.workType ?? 'unknown'}`
        : !base
          ? 'the build has no recorded base'
          : null
  if (!skip && !patterns.length)
    skip = 'test-paths is none, so no test can be tried without the change'
  const source = testSource(config, conventions)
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
  // An honest change of a check cannot be proven either, so the person sees it and nothing is refused.
  const other = incomparable(altered)
  const apart = new Set<string>()
  const proofs = new Map<string, Proof>()
  const groups = new Map<CheckOutcome, TriedTest[]>()
  for (const name of new Set(testsByCriterion.flat())) {
    const check = report.checks.find((check) => findTest(testsOf(check), name) === 'passed')
    if (skip) proofs.set(name, skipped(name, skip, check))
    else if (!check) proofs.set(name, skipped(name, 'the check did not report this test as passed'))
    else if (other.has(check.name)) {
      apart.add(name)
      proofs.set(name, skipped(name, 'the check is not the same as in the base', check))
    } else if (base) {
      try {
        const existing = filesNamingTest(root, base, writtenNames(check, name)).some((path) =>
          matchesTestPath(path, patterns),
        )
        const found = testFile(root, work, tree, patterns, changed, existing, check, name)
        if ('problem' in found) {
          proofs.set(name, skipped(name, found.problem, check))
          continue
        }
        const group = groups.get(check) ?? []
        group.push({ name, existing, file: found.file })
        groups.set(check, group)
      } catch {
        proofs.set(name, skipped(name, 'the test source file could not be read', check))
      }
    }
  }
  // Only app commands that passed with the change say anything when they fail without it.
  const appCommands = [
    ...new Set(
      appsByCriterion.flatMap((commands, index) =>
        criteria[index]?.status === 'passed' ? commands : [],
      ),
    ),
  ]
  let appProofs = new Map<string, AppProof>()
  if (appCommands.length) {
    if (skip || !base)
      for (const command of appCommands)
        appProofs.set(command, {
          command,
          status: 'not tried',
          reason: skip ?? 'the build has no recorded base',
        })
    else appProofs = await appTrial(context, appCommands, base, tree, changed, report, options)
  }
  if (base) {
    for (const [check, tests] of groups) {
      const attempt = (files: string[]) =>
        trialOnBase(root, base, tree, files, check, { ...options, tests: source })
      const trial = await attempt(changed)
      // A runner can fail because one criterion test needs the change while still giving
      // reliable results for the guards in the same execution.
      const explained =
        'outcome' in trial &&
        tests.some(({ name }) => findTest(testsOf(trial.outcome), name) === 'failed')
      for (const { name, existing } of tests)
        proofs.set(name, proofFromTrial(name, check, trial, existing, explained))
      const silent = (trial: TrialResult, test: TriedTest) => silentFailure(root, tree, trial, test)
      const unloaded = tests.filter((test) => silent(trial, test))
      if (!unloaded.length) continue
      const sensitive = tests.filter(({ name }) => proofs.get(name)?.status === 'sensitive')
      const files = new Set(sensitive.map(({ file }) => file))
      const found = await unloadedProofs(unloaded, files, changed, check, silent, attempt)
      for (const [name, proof] of found) proofs.set(name, proof)
    }
  }
  const results: CriterionResult[] = []
  for (const [index, result] of criteria.entries()) {
    const sensitivity = (testsByCriterion[index] ?? []).flatMap((name) => {
      const proof = proofs.get(name)
      return proof ? [proof] : []
    })
    const appSensitivity = (appsByCriterion[index] ?? []).flatMap((command) => {
      const proof = appProofs.get(command)
      return proof ? [proof] : []
    })
    if (!sensitivity.length && !appSensitivity.length) {
      results.push(result)
      continue
    }
    const status =
      mode === 'required' && applicable
        ? sensitivity.some((proof) => proof.status === 'insensitive')
          ? 'failed'
          : [...sensitivity.filter(({ test }) => !apart.has(test)), ...appSensitivity].some(
                (proof) => proof.status === 'not tried',
              ) && result.status === 'passed'
            ? 'unverified'
            : result.status
        : result.status
    results.push({
      ...result,
      status,
      ...(sensitivity.length ? { sensitivity } : {}),
      ...(appSensitivity.length ? { appSensitivity } : {}),
      evidence: [
        result.evidence,
        ...sensitivity.map(sensitivityEvidence),
        ...appSensitivity.map(appSensitivityEvidence),
      ].join('; '),
    })
  }
  const tried = [...proofs.values(), ...appProofs.values()]
  // The missing proof belongs to the spec as a whole; a passing guard remains verified.
  const problem = run.signal
    ? // An app command can fail for many reasons, and only a test says which failure it saw.
      [...proofs.values()].some(({ status }) => status === 'sensitive')
      ? undefined
      : UNPROVEN
    : mode === 'required' &&
        applicable &&
        tried.length > 0 &&
        !apart.size &&
        !tried.some(({ status }) => status === 'sensitive')
      ? 'A fix or feature needs a criterion test or app command that fails without the change.'
      : undefined
  return { criteria: results, ...(problem ? { problem } : {}) }
}
