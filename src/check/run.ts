// Runs detected checks one after another and keeps what a person or agent needs from each.

import {
  type ProjectRunner,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { during, type Live } from '../shared/progress.js'
import { readConfig } from './config.js'
import { conventionsIn } from './conventions.js'
import type { Check } from './detect.js'
import { couldNotRun } from './missing.js'
import { relevantLines } from './summary.js'
import {
  readTests,
  reportStamps,
  type TestNames,
  type TestSource,
  testSource,
} from './test-source.js'
import { testResults } from './tests.js'

export interface CheckOutcome extends Check {
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  /** It printed nothing for so long that it was ended. */
  silent?: true
  summary: string[]
  location: string
  /** What was missing, when the command could not start (#593). It never counts as passed. */
  couldNotRun?: string
  /** The bounded output tail, kept in memory for reading test results (#38), never recorded. */
  output?: string
  /** The tests that it names, kept in memory like the output (#640). */
  tests?: TestNames
}

/** Every test that a check names, whatever says it. */
export const testsOf = ({ tests, output = '' }: Pick<CheckOutcome, 'tests' | 'output'>) =>
  tests?.results ?? testResults(output)

export interface CheckReport {
  passed: boolean
  durationMs: number
  checks: CheckOutcome[]
}

export interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  /** Ends a check that prints nothing for this long. */
  silenceMs?: number
  bail?: boolean
  killGraceMs?: number
  project?: ProjectRunner
  signal?: AbortSignal
  /** How the tests are read; from the settings of the checkout when left out. */
  tests?: TestSource | undefined
  /** Shows each check while it runs, where a person is watching. */
  live?: Live | undefined
}

const passed = (outcome: CheckOutcome) => outcome.exitCode === 0 && !outcome.timedOut

/** Settings that cannot be read are said by who needs them, and never stop a check. */
function sourceOf(cwd: string): TestSource {
  try {
    return testSource(readConfig(cwd), conventionsIn(cwd))
  } catch {
    return testSource(null)
  }
}

/**
 * Run these checks one after another and never at once, because two of them can write the same
 * files. A check that fails does not stop the others unless `bail` says so. It does not reject for
 * a failure.
 */
export async function runChecks(checks: Check[], options: RunOptions): Promise<CheckReport> {
  const started = performance.now()
  // Non-interactive and colourless: no watch modes, no escape codes in the captured output.
  const env = { ...options.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' }
  const runner = options.project ?? projectRunner(options.cwd, options.env)
  const source = options.tests ?? sourceOf(options.cwd)
  const outcomes: CheckOutcome[] = []
  for (const check of checks) {
    const before = reportStamps(options.cwd, source)
    const result = await during(
      options.live,
      check.name,
      () =>
        runProjectCommand(
          check.command,
          {
            cwd: options.cwd,
            env,
            timeoutMs: options.timeoutMs,
            silenceMs: options.silenceMs,
            ...(options.killGraceMs === undefined ? {} : { killGraceMs: options.killGraceMs }),
            ...(options.signal ? { signal: options.signal } : {}),
          },
          runner,
        ),
      ({ exitCode, timedOut }) => exitCode === 0 && !timedOut,
    )
    const outcome: CheckOutcome = {
      ...check,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      ...(result.silent ? { silent: result.silent } : {}),
      summary: [],
      location: runner.location,
      output: result.output,
      tests: readTests(result.output, options.cwd, source, before),
    }
    const missing = result.timedOut ? null : couldNotRun(result.exitCode, result.output)
    if (missing) outcome.couldNotRun = missing
    if (!passed(outcome)) {
      outcome.summary = result.timedOut
        ? [
            result.silent
              ? `Ended after ${Math.round(result.durationMs / 1000)}s, because it printed nothing more.`
              : `Timed out after ${Math.round(options.timeoutMs / 1000)}s.`,
            ...relevantLines(result.output, 10),
          ]
        : relevantLines(result.output)
      if (result.truncated) outcome.summary.unshift('(Earlier output was dropped: over 2 MB.)')
    }
    outcomes.push(outcome)
    if (options.signal?.aborted || (options.bail && !passed(outcome))) break
  }
  return {
    passed: outcomes.length > 0 && outcomes.every(passed),
    durationMs: Math.round(performance.now() - started),
    checks: outcomes,
  }
}

export { passed as checkPassed }
