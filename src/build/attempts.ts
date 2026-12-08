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
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { currentBranch } from '../shared/git.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { loadRun } from './context.js'
import { formatCriteria, verifyCriteria } from './criteria.js'
import { workingTree } from './tree.js'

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
    })
  else
    io.out(
      [
        formatReport(report),
        ...formatCriteria(criteria),
        report.passed && !passed
          ? `Attempt ${attempt} of ${run.limit} failed: a criterion failed.`
          : `Attempt ${attempt} of ${run.limit}.`,
      ].join('\n'),
    )
  return passed ? EXIT.ok : EXIT.negative
}
