// wl check: run the target repository's checks and print a compact, trustworthy result (#8).
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, formatError, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import type { ProjectRunner } from '../integrations/project-runner.js'
import { mainRoot, repoRoot, repositoryRoots } from '../shared/git.js'
import { missingChecks, readConfig } from './config.js'
import { checkOrigin, type Detection, detectChecks } from './detect.js'
import { type CheckOutcome, type CheckReport, checkPassed, runChecks } from './run.js'

// The same guidance wherever checks are missing (wl check, wl plan start, wl build start), so the
// agent always learns the one command that fixes it instead of looking for the config format.
const NO_CHECKS_NEXT =
  'ask the person which command proves a change works, then declare it: wl config add-check test "<command>"'
const noChecks = () => new CliError('No checks found.', EXIT.refused, NO_CHECKS_NEXT)
export const NO_CHECKS = formatError(noChecks())
const USAGE = 'wl check [--list] [--bail] [--timeout <seconds>] [--json] [--for <slug>]'
const FAILURE_LINE_BUDGET = 30
const DEFAULT_TIMEOUT_SECONDS = 600

export function requireRoot(cwd: string): string {
  // Work is recorded against the repository, so from a build's worktree this is the main checkout.
  const root = mainRoot(cwd)
  if (!root)
    throw new CliError(
      'Not inside a git repository.',
      EXIT.refused,
      'ask the person which repository to work in.',
    )
  return root
}

/** Config and checks follow the files being built, even though runs share a repository identity. */
export function requireCheckout(cwd: string): string {
  return repoRoot(cwd) ?? requireRoot(cwd)
}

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

/** The published source has no value for the other conventions, so each check says its own next to it. */
const listJson = ({ found, source, ...detection }: Detection) => ({
  ...detection,
  source: source === 'convention' ? ('none' as const) : source,
  ...(found
    ? {
        conventions: found.map(({ name, file, convention }) => ({ check: name, file, convention })),
      }
    : {}),
})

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

export const checkCommand: Command = {
  summary: "Run the repository's own checks and summarise failures",
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(
      args,
      {
        list: { type: 'boolean' },
        bail: { type: 'boolean' },
        timeout: { type: 'string' },
        json: { type: 'boolean' },
        for: { type: 'string' },
      },
      USAGE,
    )
    // Imported here rather than at the top: the build module itself depends on this one. Listing
    // runs nothing, so with --for it lists the build's checks and spends no attempt (#247).
    if (values.for && values.list)
      return (await import('../build/attempts.js')).listForBuild(values.for, values.json, io)
    if (values.for)
      return (await import('../build/attempts.js')).checkForBuild(values.for, values, io)
    const roots = repositoryRoots(io.cwd)
    const root = roots?.main ?? requireRoot(io.cwd)
    const work = roots?.checkout ?? root
    warnMissingChecks(io, root, work)
    if (values.list) {
      const detection = detectOrRefuse(work)
      if (values.json) printJson(io, 'wholeloop/check-list@1', listJson(detection))
      else
        io.out(
          [
            ...detection.checks.map((check) => `${check.name}: ${check.command}`),
            ...(detection.found ? [`From ${checkOrigin(detection)}.`] : []),
          ].join('\n'),
        )
      return EXIT.ok
    }
    // Plain wl check runs where it is called: a build's worktree is checked as it stands.
    if (work !== root)
      await (await import('../build/attempts.js')).setupCurrentBuild(io, root, work)
    const report = await runRepositoryChecks(work, values, io)
    if (values.json) printJson(io, 'wholeloop/check@2', reportJson(report))
    else
      io.out(
        [
          formatReport(report),
          ...(unableChecks(report).length ? [`Next: ${UNABLE_NEXT}`] : []),
        ].join('\n'),
      )
    return report.passed ? EXIT.ok : EXIT.negative
  },
}
