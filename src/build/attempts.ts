// wl check --for <slug>: runs the checks as one attempt of a build and records the result, so
// success is always read from recorded state rather than from the agent's own report (#5, #10).

import {
  type CheckFlags,
  checkTimeoutMs,
  detectOrRefuse,
  formatReport,
  reportJson,
  runRepositoryChecks,
  unableChecks,
  warnMissingChecks,
} from '../check/command.js'
import { appSettings, readConfig, testPaths } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'
import { formatCommand } from '../check/detect.js'
import { matchesTestPath } from '../check/test-paths.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { during } from '../cli/progress.js'
import { goalOfRun, measureAttempt, settleAttempt } from '../goal/attempt.js'
import { measuredLines, unmeasuredNext, unmeasuredText } from '../goal/lines.js'
import {
  type ProjectRunner,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import {
  FIND_IT,
  requireReserved,
  reservedLines,
  reservedRounds,
  reservedSpent,
  reservedStop,
} from '../plan/reserved.js'
import { parseSpec } from '../plan/spec.js'
import { checkoutPath } from '../plan/workspace.js'
import { HEADLESS } from '../policy/policy.js'
import { currentBranch, git } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRunFile, writeRunFile } from '../state/store.js'
import { alteredLines } from './altered.js'
import { changedChecks, checksChangedLine } from './check-changes.js'
import { keepFailure, keepOutput } from './check-output.js'
import { loadRun } from './context.js'
import { formatCriteria, verifyCriteria } from './criteria.js'
import { howChecked } from './how-checked.js'
import { checkReserved } from './reserved.js'
import { verifySensitivity } from './sensitivity.js'
import { changedTestFiles } from './sensitivity-trial.js'
import { verifyUsedSettings } from './settings-choice.js'
import { prepareBuildSetup } from './setup.js'
import { treeSnapshot, workingTree } from './tree.js'
import { refuseUnresolved } from './update.js'

/** The run file with what the last failed attempt of a headless build printed. */
export const LAST_FAILURE = 'last-failure.md'

export async function setupCurrentBuild(io: Io, root: string, work: string): Promise<void> {
  const store = storeRoot(io.env)
  const branch = currentBranch(work)
  const run = listRuns(store, { repo: root }).find(
    (run) =>
      run.phase === 'building' &&
      run.branch === branch &&
      run.worktree !== null &&
      checkoutPath(root, run.worktree) === work,
  )
  if (!run) return
  refuseUnresolved(work, run)
  const setup = await prepareBuildSetup({ root, store, run, work }, readConfig(work), io.env)
  if (setup) io.err(`Setup: ${setup.command} (${setup.seconds}s).`)
}

/** What wl check --for would run for a build, without running it or recording an attempt. */
export function listForBuild(slug: string, json: boolean | undefined, io: Io): number {
  const { root, store, run, work } = loadRun(io, slug, 'wl check --list --for <slug>')
  if (run.settingsDecision?.choice !== 'leave') warnMissingChecks(io, root, work, run.slug)
  const { checks } = detectOrRefuse(work)
  const spec = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '')
  const parsed = criterionLines(spec.sections.get('Acceptance criteria') ?? '').flatMap(
    (line) => parseCriterion(line)?.checks ?? [],
  )
  const commands = [
    ...new Set(parsed.flatMap((check) => (check.kind === 'command' ? [check.command.trim()] : []))),
  ]
  const apps = parsed.flatMap((check) => (check.kind === 'app' ? [check.command.trim()] : []))
  if (json)
    printJson(io, 'wholeloop/check-list@1', {
      slug: run.slug,
      checks,
      criteria: commands,
      ...(apps.length ? { appCriteria: apps } : {}),
    })
  else
    io.out(
      [
        ...checks.map((check) => `${check.name}: ${check.command}`),
        ...(commands.length
          ? ['Criterion commands:', ...commands.map((command) => `  ${command}`)]
          : []),
        ...(apps.length
          ? [
              'App criterion commands, in order, against the running app:',
              ...apps.map((command) => `  ${command}`),
            ]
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
async function formatFiles(work: string, env: NodeJS.ProcessEnv, project: ProjectRunner) {
  const format = formatCommand(work)
  if (!format) return null
  const before = workingTree(work)
  const result = await runProjectCommand(
    format.command,
    {
      cwd: work,
      env: { ...env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
      timeoutMs: 5 * 60 * 1000,
    },
    project,
  )
  const after = workingTree(work)
  const changed =
    before === after
      ? []
      : git(work, ['diff-tree', '-r', '--name-only', before, after]).split('\n').filter(Boolean)
  return { command: format.command, exitCode: result.exitCode, changed }
}

/**
 * The files the checks themselves changed, and which of them git ignores while still tracking
 * them: a generated file committed before it was ignored, which every build then rewrites (#284).
 */
function rewrittenFiles(work: string, before: string, after: string) {
  const files = git(work, ['diff-tree', '-r', '--name-only', before, after])
    .split('\n')
    .filter(Boolean)
  let ignored: string[] = []
  try {
    // --no-index asks about the patterns alone, since git never reports a tracked file as ignored.
    ignored = git(work, ['check-ignore', '--no-index', ...files])
      .split('\n')
      .filter(Boolean)
  } catch {
    // check-ignore exits 1 when no file is ignored.
  }
  return { files, ignored }
}

const rewrittenLines = (rewritten: ReturnType<typeof rewrittenFiles> | null) =>
  !rewritten
    ? []
    : [
        `The checks changed ${rewritten.files.join(', ')}.`,
        ...rewritten.ignored.map(
          (file) =>
            `${file} is in .gitignore but still tracked; removing it from the index stops this.`,
        ),
      ]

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

/** What a builder can do with a rule alone, or that it is over for now. */
function backLines(
  { reserved }: RunState,
  { failed, tested }: { failed: string[]; tested?: boolean },
  rounds: number,
): string[] {
  const over = failed.some(
    (rule) => (reserved?.told?.find((told) => told.rule === rule)?.since ?? 0) + 1 >= rounds,
  )
  return [
    ...(tested === false ? ['No visible test changed since it failed before.'] : []),
    ...(over
      ? ['It came back as many times as it may. Change nothing more: the person decides now.']
      : FIND_IT),
  ]
}

export async function checkForBuild(
  slug: string,
  flags: CheckFlags & { json?: boolean | undefined },
  io: Io,
): Promise<number> {
  const context = loadRun(io, slug, 'wl check --for <slug>')
  const { root, store, run, work } = context
  verifyUsedSettings(work, run)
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
  requireReserved(store, run)
  const rounds = reservedRounds(root, store)
  const spent = reservedSpent(run, rounds)
  if (spent.length) {
    const { message, next } = reservedStop(slug, spent, rounds)
    // In a run the next step is of wl, so a model that tries once more did nothing wrong.
    throw io.env[HEADLESS]
      ? new CliError(message, EXIT.negative, 'end the turn here. The person decides now.')
      : new CliError(message, EXIT.refused, `the person decides now. ${next}`)
  }
  if (run.settingsDecision?.choice !== 'leave') warnMissingChecks(io, root, work, run.slug)
  const project = projectRunner(work, io.env)
  const setup =
    work !== root
      ? await during(io.live, 'setup', () =>
          prepareBuildSetup(context, readConfig(work), io.env, false, project),
        )
      : null
  if (setup) io.err(`Setup: ${setup.command} (${setup.seconds}s).`)
  const formatted = formatCommand(work)
    ? await during(io.live, 'format', () => formatFiles(work, io.env, project))
    : null
  const snapshot = treeSnapshot(work)
  const tree = snapshot.tree()
  const report = await runRepositoryChecks(work, flags, io, project)
  const unable = unableChecks(report)
  if (unable.length) {
    // An attempt is a try at making the change right, and this says nothing about the change (#593).
    appendEvent(store, run.id, root, {
      type: 'check.unable',
      checks: unable.map(({ name, couldNotRun }) => ({ name, reason: couldNotRun })),
    })
    if (flags.json) printJson(io, 'wholeloop/check@2', reportJson(report))
    else
      io.out(
        [
          ...formatLine(formatted),
          formatReport(report),
          'No attempt was used.',
          'Next: if this change removed or added what is missing, correct it and check again. Otherwise stop, and ask the person to install it or to correct the command.',
        ].join('\n'),
      )
    return EXIT.negative
  }
  // The approved spec as wl recorded it, never the copy in the work folder the agent can edit.
  const spec = readRunFile(store, run.id, 'spec.md') ?? ''
  const options = {
    cwd: work,
    env: io.env,
    project,
    timeoutMs: checkTimeoutMs(detectOrRefuse(work), flags),
    app: appSettings(readConfig(work)),
  }
  const verified = await during(io.live, 'criteria', () => verifyCriteria(spec, report, options))
  const after = snapshot.changed() ?? tree
  const detected = detectOrRefuse(work)
  const how = howChecked(context, after, detected.checks)
  const rewritten = after === tree ? null : rewrittenFiles(work, tree, after)
  const { criteria, problem } = await during(
    io.live,
    'tests without the change',
    () =>
      verifySensitivity(
        context,
        spec,
        after,
        report,
        verified,
        options,
        rewritten?.files ?? [],
        how.altered,
      ),
    (result) => !result.problem,
  )
  const checksChanged = changedChecks(run.startChecks, detected.checks)
  // A run that failed stops before its last test, so only one that passed says which ones are gone.
  const altered = report.passed ? how.withTests(report.checks) : how.altered
  const visible =
    report.passed && !problem && !criteria.some((criterion) => criterion.status === 'failed')
  const answer =
    visible && run.reserved
      ? await during(
          io.live,
          'reserved checks',
          () => checkReserved(context, after, options),
          (result) => Boolean(result && 'seen' in result && !result.seen.failed.length),
        )
      : null
  if (answer && 'unable' in answer) {
    const { unable } = answer
    appendEvent(store, run.id, root, { type: 'check.unable', checks: [unable] })
    if (flags.json)
      printJson(io, 'wholeloop/check@2', {
        ...{ ...reportJson(report), passed: false, reservedUnable: unable.reason },
      })
    else
      io.out(
        [
          ...formatLine(formatted),
          formatReport(report),
          ...formatCriteria(criteria),
          `Reserved checks: ${unable.reason}.`,
          'No attempt was used.',
          'Next: stop here, and ask the person to look at them.',
        ].join('\n'),
      )
    return EXIT.negative
  }
  // Asked for after a rule failed, because a test of the repository stays when this build is over.
  const before = run.lastCheck?.reserved?.failed.length ? run.lastCheck : null
  const patterns = testPaths(readConfig(work), conventionsIn(work).tests)
  const reserved = answer?.seen && {
    ...answer.seen,
    ...(before && patterns.length
      ? {
          tested: changedTestFiles(root, before.after ?? before.tree, after).some((path) =>
            matchesTestPath(path, patterns),
          ),
        }
      : {}),
  }
  const verifiedAll = visible && !reserved?.failed.length
  const goal = goalOfRun(store, run)
  // A change that breaks something has nothing to measure yet.
  const reading = goal && verifiedAll ? await measureAttempt(context, goal, after, io) : null
  if (reading && 'unmeasured' in reading) {
    // As with a check that could not run, this says nothing about the change, so no attempt counts.
    const { unmeasured } = reading
    appendEvent(store, run.id, root, { type: 'goal.unmeasured', unmeasured })
    if (flags.json)
      printJson(io, 'wholeloop/check@2', { ...reportJson(report), passed: false, unmeasured })
    else
      io.out(
        [
          ...formatLine(formatted),
          formatReport(report),
          ...formatCriteria(criteria),
          unmeasuredText(unmeasured),
          'No attempt was used.',
          `Next: ${unmeasuredNext(run, unmeasured)}`,
        ].join('\n'),
      )
    return EXIT.negative
  }
  const measured = reading?.measured
  const passed = verifiedAll && (!measured || measured.result === 'gain')
  const attempt = run.attempts + 1
  const lines = [
    formatReport(report),
    ...alteredLines(altered),
    ...formatCriteria(criteria),
    ...(problem ? [problem] : []),
    ...rewrittenLines(rewritten),
    ...(checksChanged.length ? [checksChangedLine(checksChanged)] : []),
    ...(reserved ? reservedLines(reserved) : []),
    ...(reserved?.failed.length ? backLines(run, reserved, rounds) : []),
    ...(measured ? measuredLines(measured) : []),
  ]
  // Before the event, so whoever reads the failure from the record finds its output too. Another
  // model may go on with the build, and running the checks to see it again would cost an attempt.
  if (!passed && io.env[HEADLESS])
    writeRunFile(store, run.id, LAST_FAILURE, `Attempt ${attempt} failed.\n\n${lines.join('\n')}\n`)
  if (passed)
    keepOutput(store, run.id, { attempt, tree: after, checks: report.checks, env: io.env })
  else keepFailure(store, run.id, { attempt, tree, checks: report.checks, env: io.env })
  appendEvent(store, run.id, root, {
    type: 'check.recorded',
    attempt,
    passed,
    tree,
    ...(rewritten ? { after } : {}),
    checks: report.checks.map((check) => ({
      name: check.name,
      location: check.location,
      passed: check.exitCode === 0 && !check.timedOut,
    })),
    criteria,
    ...(problem ? { sensitivityProblem: problem } : {}),
    ...(checksChanged.length ? { checksChanged } : {}),
    ...(altered.length ? { altered } : {}),
    ...(measured ? { goal: measured } : {}),
    ...(reserved ? { reserved } : {}),
  })
  const now = goal && measured && !passed ? loadRun(io, slug, 'wl check --for <slug>') : null
  const over = now && goal && settleAttempt(now, goal)
  if (flags.json)
    printJson(io, 'wholeloop/check@2', {
      ...reportJson(report),
      passed,
      criteria,
      ...(problem ? { sensitivityProblem: problem } : {}),
      ...(checksChanged.length ? { checksChanged } : {}),
      ...(altered.length ? { altered } : {}),
      ...(measured ? { goal: measured } : {}),
      ...(reserved ? { reserved } : {}),
      attempt,
      limit: run.limit,
      ...(formatted ? { format: formatted } : {}),
      ...(rewritten
        ? { changedByChecks: rewritten.files, ignoredButTracked: rewritten.ignored }
        : {}),
    })
  else
    io.out(
      [
        ...formatLine(formatted),
        ...lines,
        report.passed && !passed
          ? `Attempt ${attempt} of ${run.limit} failed: ${verifiedAll ? `it does not help ${goal?.slug}` : problem ? 'missing sensitivity proof' : reserved?.failed.length ? 'a reserved check failed' : 'a criterion failed'}.`
          : `Attempt ${attempt} of ${run.limit}.`,
        ...(over && goal
          ? [
              `${slug} is ${over}. Its files stay on ${run.branch}, and wl pr start ${run.branch} proposes them if the person wants them anyway.`,
              `Next: wl goal ${goal.slug} shows what is left.`,
            ]
          : []),
      ].join('\n'),
    )
  return passed ? EXIT.ok : EXIT.negative
}
