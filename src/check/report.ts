// Runs the checks that a repository declares and says how they went, for wl check and for every step that
// needs them. The words are the same everywhere, so a client always learns the one command that helps.
import type { ProjectRunner } from '../integrations/project-runner.js'
import { CliError, EXIT, formatError, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { missingChecks, readConfig } from './config.js'
import { type Detection, detectChecks } from './detect.js'
import { type CheckOutcome, type CheckReport, checkPassed, runChecks } from './run.js'

// The same guidance wherever checks are missing (wl check, wl plan start, wl build start), so the
// agent always learns the one command that fixes it instead of looking for the config format.
const NO_CHECKS_NEXT =
  'ask the person which command proves a change works, then declare it: wl config add-check test "<command>"'

const noChecks = () => new CliError('No checks found.', EXIT.refused, NO_CHECKS_NEXT)

export const NO_CHECKS = formatError(noChecks())

const FAILURE_LINE_BUDGET = 30

const DEFAULT_TIMEOUT_SECONDS = 600

/**
 * Tell the person that the worktree has fewer checks than the main checkout. It only warns, because
 * a change can remove a check on purpose.
 */
export function warnMissingChecks(io: Io, root: string, work: string, slug?: string): void {
  if (root === work) return
  let names: string[]
  try {
    names = missingChecks(readConfig(root), readConfig(work)).map(({ name }) => name)
  } catch {
    // The local check reports an invalid config itself. The primary checkout may have edits.
    return
  }
  if (names.length)
    io.err(
      `The worktree is missing configured checks from the main checkout: ${names.join(', ')}. Run wl config copy-checks${slug ? ` --for ${slug}` : ''}.`,
    )
}

/**
 * The checks of the project, or a refusal when there are none or its settings cannot be read. A
 * step that needs a proof never goes on with an empty list.
 */
export function detectOrRefuse(root: string): Detection {
  let detection: Detection
  try {
    detection = detectChecks(root)
  } catch (error) {
    throw new CliError(
      error instanceof Error ? error.message : String(error),
      EXIT.refused,
      'ask the person to fix .wholeloop/config.json.',
    )
  }
  if (!detection.checks.length) throw noChecks()
  return detection
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`

/** The checks that never started, with what each one misses (#593). */
export const unableChecks = (report: CheckReport) =>
  report.checks.filter(
    (check): check is CheckOutcome & { couldNotRun: string } => check.couldNotRun !== undefined,
  )

export const UNABLE_NEXT =
  'install what is missing, or correct the command with wl config add-check <name> "<command>" --replace.'

/**
 * How a run of the checks reads in a terminal. All the failures share a few lines, so that a model
 * that reads it is not flooded.
 */
export function formatReport(report: CheckReport): string {
  const width = Math.max(...report.checks.map((check) => check.name.length))
  const lines: string[] = []
  let budget = FAILURE_LINE_BUDGET
  for (const check of report.checks) {
    const ok = checkPassed(check)
    if (check.couldNotRun) {
      lines.push(`? ${check.name.padEnd(width)}  could not run: ${check.couldNotRun}`)
      continue
    }
    lines.push(`${ok ? '✓' : '✗'} ${check.name.padEnd(width)}  ${seconds(check.durationMs)}`)
    if (ok) continue
    const shown = check.summary.slice(0, Math.max(budget, 0))
    lines.push(...shown.map((line) => `    ${line}`))
    if (shown.length < check.summary.length)
      lines.push(
        `    … ${check.summary.length - shown.length} more lines; run ${check.command} to see them`,
      )
    budget -= shown.length
  }
  const unable = unableChecks(report).length
  const failed = report.checks.filter((check) => !checkPassed(check)).length - unable
  const of = `of ${report.checks.length} checks`
  lines.push(
    report.passed
      ? `PASS (${report.checks.length} checks, ${seconds(report.durationMs)})`
      : unable
        ? `FAIL (${failed ? `${failed} ${of} failed, ${unable} could not run` : `${unable} ${of} could not run`})`
        : `FAIL (${failed} ${of})`,
  )
  return lines.join('\n')
}

/** A run of the checks for a script, with the fields of the contract and nothing of how it ran. */
export function reportJson(report: CheckReport) {
  return {
    passed: report.passed,
    durationMs: report.durationMs,
    checks: report.checks.map(
      ({ name, command, exitCode, durationMs, timedOut, summary, location, couldNotRun }) => ({
        name,
        command,
        exitCode,
        durationMs,
        timedOut,
        summary,
        location,
        ...(couldNotRun ? { couldNotRun } : {}),
      }),
    ),
  }
}

export interface CheckFlags {
  bail?: boolean | undefined
  timeout?: string | undefined
}

/** The time each check, and each criterion command (#38), may take before it is stopped. */
export function checkTimeoutMs(detection: Detection, flags: CheckFlags): number {
  const timeoutSeconds = flags.timeout
    ? Number(flags.timeout)
    : (detection.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS)
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0)
    throw usageError(
      '--timeout needs a positive number of seconds.',
      'wl check --timeout <seconds>',
    )
  return timeoutSeconds * 1000
}

/** Run every check that the project has, for `wl check`. Refuses when it has none. */
export async function runRepositoryChecks(
  root: string,
  flags: CheckFlags,
  io: Io,
  project?: ProjectRunner,
): Promise<CheckReport> {
  const detection = detectOrRefuse(root)
  return runChecks(detection.checks, {
    cwd: root,
    env: io.env,
    timeoutMs: checkTimeoutMs(detection, flags),
    bail: flags.bail === true,
    project,
    live: io.live,
  })
}
