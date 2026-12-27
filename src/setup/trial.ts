// Proves that a build can work here before anybody plans one (#483): the main branch in a worktree
// of its own, prepared and checked as a build would be, and removed whatever happens.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { inCommit } from '../build/commit-checkout.js'
import { prepareWorktreeLinks } from '../build/worktree.js'
import { setupCommand } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import { couldNotRun } from '../check/missing.js'
import { checkTimeoutMs } from '../check/report.js'
import { type CheckOutcome, checkPassed, runChecks } from '../check/run.js'
import { relevantLines } from '../check/summary.js'
import type { TestSource } from '../check/test-source.js'
import type { SetupTrial } from '../contracts/setup.js'
import { projectRunner, runProjectCommand } from '../integrations/project-runner.js'
import { CliError, EXIT } from '../shared/errors.js'
import { defaultBranch, revision } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { during } from '../shared/progress.js'
import { sample } from './evidence.js'
import { ignoredFiles, namedIn } from './ignored.js'

const SETUP_TIMEOUT = 15 * 60 * 1000
export type Trial = Omit<SetupTrial, 'next'>
/** Whether a criterion could name one of the tests that ran. */
function named(checks: readonly CheckOutcome[], output: string): NonNullable<Trial['tests']> {
  const reading = checks.find(({ tests }) => tests?.results.size)?.tests
  const problem = checks.find(({ tests }) => tests?.problem)?.tests?.problem
  return {
    read: new Set(checks.flatMap(({ tests }) => [...(tests?.results.keys() ?? [])])).size,
    ...(reading?.from ? { from: reading.from } : {}),
    ...(reading || !problem ? {} : { problem }),
    ...(reading ? {} : { lines: sample(output) }),
  }
}
const seconds = (ms: number) => Math.round(ms / 100) / 10

/**
 * Try the setup and the checks on a commit. It answers with what failed instead of throwing, and
 * the checkout of the person is not touched.
 */
export async function trySetup(
  root: string,
  io: Io,
  signal: AbortSignal,
  progress: (line: string) => void,
  base = defaultBranch(root),
  {
    tests,
    seen,
    ran,
    commit: given,
  }: {
    tests?: TestSource
    seen?: (output: string) => void
    /** What the checks said, once all of them passed. */
    ran?: (checks: readonly CheckOutcome[]) => void
    /** The commit to try, when it is not the one that the branch has here. */
    commit?: string
  } = {},
): Promise<Trial> {
  const commit =
    given ?? revision(root, `refs/heads/${base}`) ?? revision(root, `refs/remotes/origin/${base}`)
  if (!commit)
    throw new CliError(
      `The branch ${base} has no commit to try.`,
      EXIT.refused,
      'commit the project, then run wl setup --try again.',
    )
  return inCommit(root, commit, { prefix: 'wl-setup-', name: 'base' }, async (checkout) => {
    const config = readConfig(checkout)
    const { linked } = prepareWorktreeLinks(root, checkout, config)
    const detection = detectChecks(checkout)
    if (!detection.checks.length)
      throw new CliError(
        `No checks found on ${base}.`,
        EXIT.refused,
        'wl config add-check test "<command>"',
      )
    const project = projectRunner(checkout, io.env)
    // Said only when the person chose another place than this machine.
    const where = project.source ? { location: project.location } : {}
    const env = { ...io.env, PWD: checkout, INIT_CWD: checkout }
    const trial: Trial = {
      passed: false,
      base,
      commit,
      linked,
      setup: null,
      checks: [],
      missing: [],
    }
    // Read from the checkout of the person: only what they have and Git ignores can be linked.
    const missing = (output: string) =>
      namedIn(
        output,
        ignoredFiles(root).filter((path) => !existsSync(join(checkout, path))),
      )
    const setup = setupCommand(config, checkout)
    if (setup) {
      progress(`Setup: ${setup.command}`)
      const options = { cwd: checkout, env, timeoutMs: SETUP_TIMEOUT, signal }
      const result = await during(
        io.live,
        'setup',
        () => runProjectCommand(setup.command, options, project, 'setup'),
        ({ exitCode, timedOut }) => exitCode === 0 && !timedOut,
      )
      const passed = result.exitCode === 0 && !result.timedOut
      const unable = result.timedOut ? null : couldNotRun(result.exitCode, result.output)
      trial.setup = {
        command: setup.command,
        ...where,
        seconds: seconds(result.durationMs),
        passed,
        ...(passed ? {} : { output: relevantLines(result.output) }),
        ...(unable ? { couldNotRun: unable } : {}),
      }
      if (!passed) return { ...trial, missing: missing(result.output) }
    }
    if (signal.aborted) return trial
    const step = ({ name, command, durationMs, summary, ...outcome }: CheckOutcome) => {
      const passed = outcome.exitCode === 0 && !outcome.timedOut
      return {
        name,
        command,
        ...where,
        seconds: seconds(durationMs),
        passed,
        ...(passed ? {} : { output: summary }),
        ...(outcome.couldNotRun ? { couldNotRun: outcome.couldNotRun } : {}),
      }
    }
    progress(`Checks: ${detection.checks.map(({ name }) => name).join(', ')}`)
    const report = await runChecks(detection.checks, {
      cwd: checkout,
      env,
      timeoutMs: checkTimeoutMs(detection, {}),
      project,
      signal,
      live: io.live,
      ...(tests ? { tests } : {}),
    })
    const output = report.checks.map(({ output = '' }) => output).join('\n')
    seen?.(output)
    if (report.passed) ran?.(report.checks)
    const failed = report.checks.filter((outcome) => !checkPassed(outcome))
    return {
      ...trial,
      passed: report.passed,
      checks: report.checks.map(step),
      ...(report.passed ? { tests: named(report.checks, output) } : {}),
      missing: missing(failed.map(({ output = '' }) => output).join('\n')),
    }
  })
}
