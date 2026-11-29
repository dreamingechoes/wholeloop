// wl check --for <slug>: runs the checks as one attempt of a build and records the result, so
// success is always read from recorded state rather than from the agent's own report (#5, #10).
import { type CheckFlags, formatReport, reportJson, runRepositoryChecks } from '../check/command.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { currentBranch } from '../shared/git.js'
import { appendEvent } from '../state/store.js'
import { loadRun } from './context.js'
import { workingTree } from './tree.js'

export async function checkForBuild(
  slug: string,
  flags: CheckFlags & { json?: boolean | undefined },
  io: Io,
): Promise<number> {
  const context = loadRun(io, slug, 'wl check --for <slug>')
  const { root, store, run } = context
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
  if (currentBranch(root) !== run.branch)
    throw new CliError(
      `${slug} is built on ${run.branch}, not on the current branch.`,
      EXIT.refused,
      `wl build start ${slug}`,
    )

  const tree = workingTree(root)
  const report = await runRepositoryChecks(root, flags, io)
  const attempt = run.attempts + 1
  appendEvent(store, run.id, root, {
    type: 'check.recorded',
    attempt,
    passed: report.passed,
    tree,
    checks: report.checks.map((check) => ({
      name: check.name,
      passed: check.exitCode === 0 && !check.timedOut,
    })),
  })
  if (flags.json)
    printJson(io, 'wholeloop/check@1', { ...reportJson(report), attempt, limit: run.limit })
  else io.out(`${formatReport(report)}\nAttempt ${attempt} of ${run.limit}.`)
  return report.passed ? EXIT.ok : EXIT.negative
}
