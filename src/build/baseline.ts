// Checks the base before a build, so a failure the change did not cause is found before any code
// is written and never costs an attempt (#28).

import type { Check } from '../check/config.js'
import { formatReport, runRepositoryChecks } from '../check/report.js'
import { type ProjectRunner, projectRunner } from '../integrations/project-runner.js'
import { CliError, EXIT } from '../shared/errors.js'
import { headCommit } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { checkNames } from '../shared/variables.js'
import { readIntake } from '../state/intake.js'
import type { RunState } from '../state/run-state.js'
import { latestBaseline } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import type { RunContext } from './context.js'
import { keepTestsOfBase, rememberTests } from './how-checked.js'
import { workingTree } from './tree.js'

/** The first words of the refusal, by which a run knows that its task is not the problem (#549). */
export const BASE_FAILS = 'The base already fails its checks'

type Baseline = NonNullable<RunState['baseline']>

/** What passed with fewer variables also passes with these, and the other way round it may not (#608). */
const enoughVariables = ({ variables }: Baseline, names: readonly string[] | undefined) =>
  variables ? !names || variables.every((name) => names.includes(name)) : !names

/**
 * Whether an earlier check of the base still says something of these checks: the same commands, in
 * the same place and with the same variables.
 */
export const sameChecks = (
  baseline: Baseline,
  checks: Check[],
  runner: ProjectRunner,
  env: NodeJS.ProcessEnv,
) =>
  enoughVariables(baseline, checkNames(env)) &&
  baseline.checks.length === checks.length &&
  baseline.checks.every(
    (check, index) =>
      check.name === checks[index]?.name &&
      check.command === checks[index]?.command &&
      (check.location ?? 'local') === runner.location &&
      (check.bindingSource ?? null) === runner.source,
  )

/** The factory checks the base before it takes a task (#549), and the build does not repeat it. */
function checkedBefore(store: string, root: string, tree: string): Baseline | null {
  const { base } = readIntake(store, root)
  if (!base?.passed || base.tree !== tree) return null
  const { commit, passed, at, checks, variables } = base
  return { at, commit, tree, passed, checks, ...(variables ? { variables } : {}) }
}

/** How the base stands, with its hour when it was checked before. */
export function describeBaseline(baseline: Baseline, reused: boolean): string {
  const when = `checked ${baseline.at.slice(0, 16).replace('T', ' ')} UTC`
  if (baseline.passed) return `Base: all checks pass${reused ? ` (${when})` : ''}.`
  const failing = baseline.checks.filter((check) => !check.passed).map((check) => check.name)
  return `Base: failing (${failing.join(', ')}), ${when}.`
}

/**
 * Runs the checks on the base, or reuses a passing result recorded for the same tree and the
 * same checks. Only passing results are reused: a failing base is usually being fixed, and the
 * person needs the current failure, not an old one. Refuses when the base fails.
 */
export async function checkBase(
  { root, store, run, work }: RunContext,
  checks: Check[],
  io: Io,
  recheck: boolean,
): Promise<{ baseline: Baseline; reused: boolean }> {
  // The base is checked where the build will run: its worktree, or the person's checkout.
  const tree = workingTree(work)
  const runner = projectRunner(work, io.env)
  const known = recheck
    ? null
    : (latestBaseline(store, root, tree) ?? checkedBefore(store, root, tree))
  if (known?.passed && sameChecks(known, checks, runner, io.env)) {
    // Recorded in this run too, so its commit and pull request can say the base passed.
    const baseline = {
      ...known,
      checks: known.checks.map((check) => ({
        ...check,
        location: check.location ?? runner.location,
      })),
    }
    const { at, ...observed } = baseline
    appendEvent(store, run.id, root, { type: 'check.baseline', checkedAt: at, ...observed })
    keepTestsOfBase(store, root, run, tree)
    return { baseline, reused: true }
  }

  const report = await runRepositoryChecks(work, {}, io, runner)
  const variables = checkNames(io.env)
  const observed = {
    ...(variables ? { variables } : {}),
    commit: headCommit(work),
    tree,
    passed: report.passed,
    checks: report.checks.map((check) => ({
      name: check.name,
      command: check.command,
      location: check.location,
      ...(runner.source ? { bindingSource: runner.source } : {}),
      passed: check.exitCode === 0 && !check.timedOut,
    })),
  }
  // Recorded even when the build is refused: it describes the repository, not the build.
  const { at } = appendEvent(store, run.id, root, { type: 'check.baseline', ...observed })
  if (!report.passed)
    throw new CliError(
      [
        `${BASE_FAILS}, before any change:`,
        formatReport(report),
        ...(variables
          ? ['The checks received only the variables of the grant: wl policy show names them.']
          : []),
        'Options:',
        `- Fix the base first, in its own change, then run wl build start ${run.slug} again.`,
        '- If a check is known to be broken and unrelated, leave it out in .wholeloop/config.json and say so in the spec.',
        '- If the spec depends on the failing behaviour, plan it again.',
      ].join('\n'),
      EXIT.refused,
      'show the person the summary and ask which option to take.',
    )
  rememberTests(store, root, tree, report.checks)
  keepTestsOfBase(store, root, run, tree)
  return { baseline: { at, ...observed }, reused: false }
}
