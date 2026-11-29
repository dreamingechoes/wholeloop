// Verifies each acceptance criterion after the checks of an attempt (#38). Passing checks are the
// gate; each criterion then needs its own result, read from what really ran: a test in a check's
// output, a command wl runs itself, or the person. Nothing here trusts the agent's report.
import type { CheckReport } from '../check/run.js'
import { findTest, testResults } from '../check/tests.js'
import { type CriterionCheck, criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import { runCommand } from '../shared/process.js'
import type { CriterionResult, CriterionStatus } from '../state/events.js'

export interface VerifyOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
}

// When a criterion has several checks, the worst result decides it.
const RANK: CriterionStatus[] = ['failed', 'not run', 'unverified', 'person', 'passed']
const worst = (statuses: CriterionStatus[]) =>
  RANK.find((status) => statuses.includes(status)) ?? 'passed'

/** The result of every criterion in the spec, in order. */
export async function verifyCriteria(
  specText: string,
  report: CheckReport,
  options: VerifyOptions,
): Promise<CriterionResult[]> {
  const outputs = report.checks.map((check) => ({
    name: check.name,
    results: testResults(check.output ?? ''),
  }))
  // A runner that names passing tests makes a missing name a failure; one that names none, such as
  // a quiet reporter, cannot confirm anything, so the criterion stays unverified.
  const namesPassing = outputs.some(({ results }) =>
    [...results.values()].some((status) => status === 'passed'),
  )
  const results: CriterionResult[] = []
  for (const line of criterionLines(
    parseSpec(specText).sections.get('Acceptance criteria') ?? '',
  )) {
    const criterion = parseCriterion(line)
    if (!criterion) {
      results.push({
        text: line,
        status: 'unverified',
        evidence: 'its "checked by" form is not one wl can read',
      })
      continue
    }
    const parts: { status: CriterionStatus; evidence: string }[] = []
    for (const check of criterion.checks)
      parts.push(await verifyOne(check, report, outputs, namesPassing, options))
    results.push({
      text: criterion.text,
      status: worst(parts.map((part) => part.status)),
      evidence: parts.map((part) => part.evidence).join('; '),
    })
  }
  return results
}

async function verifyOne(
  check: CriterionCheck,
  report: CheckReport,
  outputs: { name: string; results: ReturnType<typeof testResults> }[],
  namesPassing: boolean,
  options: VerifyOptions,
): Promise<{ status: CriterionStatus; evidence: string }> {
  if (check.kind === 'person')
    return {
      status: 'person',
      evidence: `for the person${check.detail ? `, ${check.detail}` : ''}`,
    }
  if (check.kind === 'test') {
    for (const { name, results } of outputs) {
      const status = findTest(results, check.name)
      if (status === 'passed')
        return { status: 'passed', evidence: `test "${check.name}" passed in ${name}` }
      if (status === 'failed')
        return { status: 'failed', evidence: `test "${check.name}" failed in ${name}` }
      if (status === 'skipped')
        return { status: 'failed', evidence: `test "${check.name}" was skipped in ${name}` }
    }
    return namesPassing
      ? { status: 'failed', evidence: `no test named "${check.name}" ran in the checks` }
      : {
          status: 'unverified',
          evidence: `the checks do not list passing tests by name, so test "${check.name}" cannot be confirmed; a check with a verbose reporter would`,
        }
  }
  // Running a command costs time and its result means little on a change that already fails.
  if (!report.passed) return { status: 'not run', evidence: 'the checks failed first' }
  const result = await runCommand(check.command, {
    cwd: options.cwd,
    env: { ...options.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
    timeoutMs: options.timeoutMs,
  })
  const seconds = `${(result.durationMs / 1000).toFixed(1)}s`
  if (result.timedOut)
    return {
      status: 'failed',
      evidence: `command "${check.command}" timed out after ${Math.round(options.timeoutMs / 1000)}s`,
    }
  if (result.exitCode === 0)
    return { status: 'passed', evidence: `command "${check.command}" exited 0 in ${seconds}` }
  const last = result.output.trim().split('\n').at(-1)?.trim()
  return {
    status: 'failed',
    evidence: `command "${check.command}" exited ${result.exitCode}${last ? `: ${last.slice(0, 160)}` : ''}`,
  }
}

const MARK: Record<CriterionStatus, string> = {
  passed: '✓',
  failed: '✗',
  'not run': '-',
  unverified: '?',
  person: '◦',
}

/** One line per criterion, as wl check --for and wl build finish print them. */
export function formatCriteria(results: readonly CriterionResult[]): string[] {
  if (!results.length) return []
  return [
    'Criteria:',
    ...results.map((result) => `  ${MARK[result.status]} ${result.text}: ${result.evidence}`),
  ]
}
