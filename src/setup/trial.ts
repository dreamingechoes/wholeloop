// Proves that a build can work here before anybody plans one (#483): the main branch in a worktree
// of its own, prepared and checked as a build would be, and removed whatever happens.
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareWorktreeLinks } from '../build/worktree.js'
import { checkTimeoutMs } from '../check/command.js'
import { readConfig, setupCommand } from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import { couldNotRun } from '../check/missing.js'
import { type CheckOutcome, checkPassed, runChecks } from '../check/run.js'
import { relevantLines } from '../check/summary.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { during } from '../cli/progress.js'
import type { SetupTrial } from '../contracts/setup.js'
import { projectRunner, runProjectCommand } from '../integrations/project-runner.js'
import { defaultBranch, git, revision } from '../shared/git.js'
import { untilCleaned } from '../shared/interrupt.js'
import { realPath } from '../state/location.js'
import { ignoredFiles, namedIn } from './ignored.js'

const SETUP_TIMEOUT = 15 * 60 * 1000
export type Trial = Omit<SetupTrial, 'next'>
const seconds = (ms: number) => Math.round(ms / 100) / 10

export async function trySetup(
  root: string,
  io: Io,
  signal: AbortSignal,
  progress: (line: string) => void,
  base = defaultBranch(root),
): Promise<Trial> {
  const commit =
    revision(root, `refs/heads/${base}`) ?? revision(root, `refs/remotes/origin/${base}`)
  if (!commit)
    throw new CliError(
      `The branch ${base} has no commit to try.`,
      EXIT.refused,
      'commit the project, then run wl setup --try again.',
    )
  return untilCleaned(async () => {
    const folder = realPath(mkdtempSync(join(tmpdir(), 'wl-setup-')))
    const checkout = join(folder, 'base')
    let added = false
    try {
      git(root, ['worktree', 'add', '--quiet', '--detach', checkout, commit])
      added = true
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
      const setup = setupCommand(config, (file) => existsSync(join(checkout, file)))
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
      })
      const failed = report.checks.filter((outcome) => !checkPassed(outcome))
      return {
        ...trial,
        passed: report.passed,
        checks: report.checks.map(step),
        missing: missing(failed.map(({ output = '' }) => output).join('\n')),
      }
    } finally {
      if (added) git(root, ['worktree', 'remove', '--force', '--force', checkout])
      rmSync(folder, { recursive: true, force: true })
    }
  })
}
