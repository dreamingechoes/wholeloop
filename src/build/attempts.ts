// wl check --for <slug>: runs the checks as one attempt of a build and records the result, so
// success is always read from recorded state rather than from the agent's own report (#5, #10).
import {
  type CheckFlags,
  checkTimeoutMs,
  detectOrRefuse,
  formatReport,
  reportJson,
  runRepositoryChecks,
} from '../check/command.js'
import { formatCommand } from '../check/detect.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'
import { currentBranch, git } from '../shared/git.js'
import { runCommand } from '../shared/process.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { loadRun } from './context.js'
import { formatCriteria, verifyCriteria } from './criteria.js'
import { workingTree } from './tree.js'
import { refuseUnresolved } from './update.js'

/** What wl check --for would run for a build, without running it or recording an attempt. */
export function listForBuild(slug: string, json: boolean | undefined, io: Io): number {
  const { store, run, work } = loadRun(io, slug, 'wl check --list --for <slug>')
  const { checks } = detectOrRefuse(work)
  const spec = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '')
  const criteria = criterionLines(spec.sections.get('Acceptance criteria') ?? '').flatMap((line) =>
    (parseCriterion(line)?.checks ?? []).flatMap((check) =>
      check.kind === 'command' ? [check.command.trim()] : [],
    ),
  )
  const commands = [...new Set(criteria)]
  if (json) printJson(io, 'wholeloop/check-list@1', { slug: run.slug, checks, criteria: commands })
  else
    io.out(
      [
        ...checks.map((check) => `${check.name}: ${check.command}`),
        ...(commands.length
          ? ['Criterion commands:', ...commands.map((command) => `  ${command}`)]
          : []),
        `Nothing ran. Run them as one attempt with wl check --for ${run.slug}.`,
      ].join('\n'),
    )
  return EXIT.ok
}

/**
 * Runs the repository's format command before the checks, so the commit hook finds nothing to
 * reformat (#259), and says which files it changed. A failing formatter does not stop the
 * attempt: the checks report what is wrong with the files as they are.
 */
async function formatFiles(work: string, env: NodeJS.ProcessEnv) {
  const format = formatCommand(work)
  if (!format) return null
  const before = workingTree(work)
  const result = await runCommand(format.command, {
    cwd: work,
    env: { ...env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
    timeoutMs: 5 * 60 * 1000,
  })
  const after = workingTree(work)
  const changed =
    before === after
      ? []
      : git(work, ['diff-tree', '-r', '--name-only', before, after]).split('\n').filter(Boolean)
  return { command: format.command, exitCode: result.exitCode, changed }
}

const formatLine = (formatted: Awaited<ReturnType<typeof formatFiles>>) =>
  !formatted
    ? []
    : formatted.exitCode !== 0
      ? [
          `Format: ${formatted.command} exited ${formatted.exitCode ?? 'by timeout'}; the checks ran on the files as they are.`,
        ]
      : [
          `Format: ${formatted.command} ${formatted.changed.length ? `changed ${formatted.changed.join(', ')}` : 'changed nothing'}.`,
        ]

export async function checkForBuild(
  slug: string,
  flags: CheckFlags & { json?: boolean | undefined },
  io: Io,
): Promise<number> {
  const context = loadRun(io, slug, 'wl check --for <slug>')
  const { root, store, run, work } = context
  if (run.phase === 'planning' || run.phase === 'approved' || !run.branch)
    throw new CliError(`No build in progress for ${slug}.`, EXIT.refused, `wl build start ${slug}`)
  if (run.phase === 'committed' || run.phase === 'in review')
    throw new CliError(`${slug} is already committed.`, EXIT.refused, `wl pr ${slug}`)
  if (run.phase === 'blocked')
    throw new CliError(
      `Attempt limit (${run.limit}) reached for ${slug}.`,
      EXIT.refused,
      `ask the person to review the failures with you; they may raise the limit with wl build start ${slug} --limit <n>.`,
    )
  if (currentBranch(work) !== run.branch)
    throw new CliError(
      `${slug} is built on ${run.branch}, not on the current branch.`,
      EXIT.refused,
      `wl build start ${slug}`,
    )

  // Markers left from a merge of the base would fail a check and spend an attempt (#247).
  refuseUnresolved(work, run)
  const formatted = await formatFiles(work, io.env)
  const tree = workingTree(work)
  const report = await runRepositoryChecks(work, flags, io)
  // The approved spec as wl recorded it, never the copy in the work folder the agent can edit.
  const criteria = await verifyCriteria(readRunFile(store, run.id, 'spec.md') ?? '', report, {
    cwd: work,
    env: io.env,
    timeoutMs: checkTimeoutMs(detectOrRefuse(work), flags),
  })
  const passed = report.passed && !criteria.some((criterion) => criterion.status === 'failed')
  const attempt = run.attempts + 1
  appendEvent(store, run.id, root, {
    type: 'check.recorded',
    attempt,
    passed,
    tree,
    checks: report.checks.map((check) => ({
      name: check.name,
      passed: check.exitCode === 0 && !check.timedOut,
    })),
    criteria,
  })
  if (flags.json)
    printJson(io, 'wholeloop/check@1', {
      ...reportJson(report),
      passed,
      criteria,
      attempt,
      limit: run.limit,
      ...(formatted ? { format: formatted } : {}),
    })
  else
    io.out(
      [
        ...formatLine(formatted),
        formatReport(report),
        ...formatCriteria(criteria),
        report.passed && !passed
          ? `Attempt ${attempt} of ${run.limit} failed: a criterion failed.`
          : `Attempt ${attempt} of ${run.limit}.`,
      ].join('\n'),
    )
  return passed ? EXIT.ok : EXIT.negative
}
