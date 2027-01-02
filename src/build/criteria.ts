// Verifies each acceptance criterion after the checks of an attempt (#38). Passing checks are the
// gate; each criterion then needs its own result, read from what really ran: a test in a check's
// output, a command wl runs itself, a command against the running app, or the person. Nothing here
// trusts the agent's report.

import { type AppSettings, appSettings } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { type CheckReport, testsOf } from '../check/run.js'
import { findTest, namesTest } from '../check/tests.js'
import {
  type ProjectRunner,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { type CriterionCheck, criterionLines, parseCriterion } from '../plan/criteria.js'
import { locateScripts } from '../plan/scripts.js'
import { parseSpec } from '../plan/spec.js'
import { withFailureOutput } from '../shared/evidence.js'
import { HEADLESS } from '../shared/headless.js'
import { runCommand } from '../shared/process.js'
import { checkVariables } from '../shared/variables.js'
import type { CriterionResult, CriterionStatus } from '../state/events.js'
import { type AppStart, startApp } from './app.js'

export interface VerifyOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  project?: ProjectRunner
  /** How the repository starts its app; read from the worktree's config when left out. */
  app?: AppSettings | null
}

/** The repository's app settings, or null when they are missing or the config cannot be read. */
export function appFor(options: VerifyOptions): AppSettings | null {
  if (options.app !== undefined) return options.app
  try {
    return appSettings(readConfig(options.cwd))
  } catch {
    return null
  }
}

/**
 * The variables of a command that proves a criterion. They are the ones of a check, so it sees no
 * token that the person did not allow by its name.
 */
export const commandEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...checkVariables(env),
  CI: '1',
  NO_COLOR: '1',
  FORCE_COLOR: '0',
})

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
    results: testsOf(check),
    problem: check.tests?.problem,
  }))
  // A runner that names passing tests makes a missing name a failure; one that names none, such as
  // a quiet reporter, cannot confirm anything, so the criterion stays unverified.
  const namesPassing = outputs.some(({ results }) =>
    [...results.values()].some((status) => status === 'passed'),
  )
  const results: CriterionResult[] = []
  // Each distinct command runs once per attempt, however many criteria name it (#70).
  const commands = new Map<string, { status: CriterionStatus; evidence: string; at: number }>()
  const lines = criterionLines(parseSpec(specText).sections.get('Acceptance criteria') ?? '')
  // The app starts at the first app criterion and serves the rest, in spec order.
  const session: { started?: Promise<AppStart> } = {}
  const app = (settings: AppSettings) =>
    (session.started ??= startApp(settings, { cwd: options.cwd, env: commandEnv(options.env) }))
  try {
    for (const [index, line] of lines.entries()) {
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
      for (const check of criterion.checks) {
        if (check.kind === 'app') {
          parts.push(await verifyApp(check.command, report, options, app))
          continue
        }
        if (check.kind !== 'command') {
          parts.push(verifyOne(check, outputs, namesPassing))
          continue
        }
        const command = check.command.trim()
        const earlier = commands.get(command)
        if (earlier) {
          parts.push({
            status: earlier.status,
            evidence: `command ${quoted(command)}: same result as criterion ${earlier.at}`,
          })
          continue
        }
        const part = await verifyCommand(command, report, options)
        commands.set(command, { ...part, at: index + 1 })
        parts.push(part)
      }
      results.push({
        text: criterion.text,
        status: worst(parts.map((part) => part.status)),
        evidence: parts.map((part) => part.evidence).join('; '),
      })
    }
  } finally {
    const running = await session.started
    if (running && 'app' in running) await running.app.stop()
  }
  return results
}

/** Why app criteria cannot run in this attempt, or null when they can. */
export function appUnavailable(report: CheckReport, options: VerifyOptions): string | null {
  if (!report.passed) return 'the checks failed first'
  const runner = options.project ?? projectRunner(options.cwd, options.env)
  // Serving a port from a container or another host is not supported yet. Running the app here
  // instead would quietly undo the person's choice of where project code runs.
  if (runner.source)
    return `app criteria run only on the person's machine, and run.project is bound to ${runner.location}`
  if (!appFor(options)) return 'no app-start is set'
  return null
}

async function verifyApp(
  command: string,
  report: CheckReport,
  options: VerifyOptions,
  app: (settings: AppSettings) => Promise<AppStart>,
): Promise<{ status: CriterionStatus; evidence: string }> {
  const unavailable = appUnavailable(report, options)
  const settings = appFor(options)
  if (unavailable || !settings)
    return { status: 'not run', evidence: unavailable ?? 'no app-start is set' }
  const running = await app(settings)
  if ('reason' in running)
    return {
      status: 'not run',
      evidence: withFailureOutput(`the app did not start: ${running.reason}`, running.output),
    }
  return runAppCommand(command, running.app.url, options)
}

/** Runs one app command against an address and words its result as criterion evidence. */
export async function runAppCommand(
  command: string,
  url: string,
  options: Pick<VerifyOptions, 'cwd' | 'env' | 'timeoutMs'>,
): Promise<{ status: CriterionStatus; evidence: string; exitCode: number | null }> {
  const result = await runCommand(locateScripts(command, options.cwd), {
    cwd: options.cwd,
    env: { ...commandEnv(options.env), WHOLELOOP_APP_URL: url },
    timeoutMs: options.timeoutMs,
    records: { command, run: options.env[HEADLESS] },
  })
  const name = `app command ${quoted(command)}`
  if (result.timedOut)
    return {
      status: 'failed',
      exitCode: null,
      evidence: withFailureOutput(
        `${name} timed out after ${Math.round(options.timeoutMs / 1000)}s against the running app`,
        result.output,
      ),
    }
  if (result.exitCode === 0)
    return {
      status: 'passed',
      exitCode: 0,
      evidence: `${name} exited 0 in ${(result.durationMs / 1000).toFixed(1)}s against the running app`,
    }
  return {
    status: 'failed',
    exitCode: result.exitCode,
    evidence: withFailureOutput(
      `${name} exited ${result.exitCode} against the running app`,
      result.output,
    ),
  }
}

/** A check that starts nothing: a person, or a test that the checks of the project already ran. */
export function verifyOne(
  check: Exclude<CriterionCheck, { kind: 'command' } | { kind: 'app' }>,
  outputs: { name: string; results: ReturnType<typeof testsOf>; problem: string | undefined }[],
  namesPassing: boolean,
): { status: CriterionStatus; evidence: string } {
  if (check.kind === 'person')
    return {
      status: 'person',
      evidence: `for the person${check.detail ? `, ${check.detail}` : ''}`,
    }
  // What is left is a test, read from the checks' output.
  for (const { name, results } of outputs) {
    const status = findTest(results, check.name)
    if (status === 'passed')
      return { status: 'passed', evidence: `test "${check.name}" passed in ${name}` }
    if (status === 'failed')
      return { status: 'failed', evidence: `test "${check.name}" failed in ${name}` }
    if (status === 'skipped')
      return { status: 'failed', evidence: `test "${check.name}" was skipped in ${name}` }
    if (status === 'unknown') {
      const [, word] =
        [...results.words].find(([full]) => full === check.name || namesTest(full, check.name)) ??
        []
      return {
        status: 'unverified',
        evidence: `test "${check.name}" ended as "${word}" in ${name}, which wl does not know as a result; check the criterion by a command`,
      }
    }
  }
  return namesPassing
    ? { status: 'failed', evidence: `no test named "${check.name}" ran in the checks` }
    : {
        status: 'unverified',
        evidence: [
          `the checks do not list passing tests by name, so test "${check.name}" cannot be confirmed`,
          ...outputs.flatMap(({ problem }) => problem ?? []).slice(0, 1),
          'set test-report or test-format, or check the criterion by a command',
        ].join('; '),
      }
}

async function verifyCommand(
  command: string,
  report: CheckReport,
  options: VerifyOptions,
): Promise<{ status: CriterionStatus; evidence: string }> {
  // Running a command costs time and its result means little on a change that already fails.
  if (!report.passed) return { status: 'not run', evidence: 'the checks failed first' }
  // A command that is one of the checks already ran in this attempt, and passed.
  const check = report.checks.find((outcome) => outcome.command.trim() === command)
  if (check)
    return {
      status: 'passed',
      evidence: `command ${quoted(command)} is the check ${check.name}, which passed in this attempt`,
    }
  const result = await runProjectCommand(
    locateScripts(command, options.cwd),
    {
      cwd: options.cwd,
      env: commandEnv(options.env),
      timeoutMs: options.timeoutMs,
    },
    options.project ?? projectRunner(options.cwd, options.env),
  )
  const seconds = `${(result.durationMs / 1000).toFixed(1)}s`
  if (result.timedOut)
    return {
      status: 'failed',
      evidence: withFailureOutput(
        `command ${quoted(command)} timed out after ${Math.round(options.timeoutMs / 1000)}s`,
        result.output,
      ),
    }
  if (result.exitCode === 0)
    return { status: 'passed', evidence: `command ${quoted(command)} exited 0 in ${seconds}` }
  return {
    status: 'failed',
    evidence: withFailureOutput(
      `command ${quoted(command)} exited ${result.exitCode}`,
      result.output,
    ),
  }
}

/** A command as evidence names it: in backticks when it holds double quotes, so it reads whole. */
export const quoted = (command: string) =>
  command.includes('"') ? `\`${command}\`` : `"${command}"`

const MARK: Record<CriterionStatus, string> = {
  passed: '✓',
  failed: '✗',
  'not run': '-',
  unverified: '?',
  person: '◦',
}

/** Indent command output under its criterion so it reads as evidence for that check. */
export function formatCriteria(results: readonly CriterionResult[]): string[] {
  if (!results.length) return []
  return [
    'Criteria:',
    ...results.map(
      ({ status, text, evidence }) =>
        `  ${MARK[status]} ${text}: ${evidence.replaceAll('\n', '\n    ')}`,
    ),
  ]
}
