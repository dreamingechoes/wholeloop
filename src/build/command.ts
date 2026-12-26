// wl build start | finish | commit: the build half of the loop (#10). The agent edits files; these
// commands own the branch, the limits and the commit, and report only recorded results.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { detectOrRefuse } from '../check/command.js'
import {
  attemptLimit,
  type Check,
  CONFIG_PATH,
  type Config,
  readConfig,
  verifyLevel,
  worktreesOn,
} from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { asRefusal, CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { criteriaStop, personCriteria } from '../confirm/standing.js'
import { buildCost } from '../cost/command.js'
import { GUIDE_FILE, guideStart, handGuide, type PickedGuide, pickGuide } from '../guides/give.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { followLessons } from '../learn/adopted.js'
import { headlessLessons, startLines } from '../learn/lessons.js'
import { trackerReference } from '../plan/issue.js'
import { branchName, DEFAULT_BRANCH_PATTERN } from '../plan/naming.js'
import { requireReserved, reservedLines, reservedMoved, reservedStands } from '../plan/reserved.js'
import { parseSpec } from '../plan/spec.js'
import {
  checkoutPath,
  shownPath,
  specPath,
  WORK_DIR,
  workFolder,
  worktreePath,
} from '../plan/workspace.js'
import {
  actor,
  authorize,
  checkedDiff,
  decisionLine,
  policyDecides,
  proof,
  reviewedTree,
} from '../policy/decision.js'
import {
  activePolicy,
  approvalRestriction,
  ask,
  HEADLESS,
  type PolicyDecision,
} from '../policy/policy.js'
import { openSummary, readSummary, SUMMARY, summaryPath } from '../pr/summary.js'
import { publishedReference } from '../publication/reference.js'
import { prepareLaunch } from '../release/launch.js'
import { roundsText, stopText } from '../review/gate.js'
import { gateReport, nextLines } from '../review/gate-lines.js'
import { heldGate } from '../review/held.js'
import { standingNow } from '../review/round.js'
import { commitProblem } from '../rules/commit.js'
import { repositoryFile } from '../rules/files.js'
import {
  type RepositoryRule,
  repositoryPreferences,
  rulesFor,
  rulesLines,
  rulesPayload,
} from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { buildGate } from '../run/clients.js'
import { answeredHeadless, requireHeadlessReply } from '../run/guard.js'
import { keepCommit, openFollowUp } from '../run/review.js'
import {
  baseCommit,
  branchExists,
  commitsBehind,
  currentBranch,
  defaultBranch,
  fetchBranch,
  git,
  headCommit,
  remoteBranchExists,
  treeOf,
  uncommittedPaths,
  validBranchName,
} from '../shared/git.js'
import { ISOLATED } from '../shared/isolated.js'
import { signalBuildLines, unreproducedText } from '../signals/proof.js'
import type { NewEvent } from '../state/events.js'
import { checkedTree, type RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import {
  appendEvent,
  fullEvent,
  readRun,
  readRunFile,
  readUserConfig,
  writeRunFile,
} from '../state/store.js'
import { alteredLines } from './altered.js'
import { formatAttention } from './attention.js'
import { keepsAttribution, withoutAttribution } from './attribution.js'
import { checkBase, describeBaseline } from './baseline.js'
import { attentionBetween, otherCommits, treeChanges } from './changes.js'
import { checksChangedLine } from './check-changes.js'
import { loadRun, type RunContext, requireApprovedSpec } from './context.js'
import { formatCriteria } from './criteria.js'
import { exactLines, ignoredLine } from './exact.js'
import { type HookName, runCommitHooks } from './hooks.js'
import { commitMessage, plain } from './message.js'
import { clearPreparation } from './preparation.js'
import { REMOVE_USAGE, remove } from './remove.js'
import {
  chooseSettings,
  committedSettings,
  copySettings,
  leavesSettingsUncommitted,
  SETTINGS_CHOICES,
  type SettingsDecision,
  verifyChosenSettings,
  verifyUsedSettings,
} from './settings-choice.js'
import { settingsCommitMessage } from './settings-commit.js'
import { prepareBuildSetup } from './setup.js'
import { sharedSettings } from './shared-settings.js'
import { startPoint } from './start-point.js'
import { commitTree, treeWithoutSettings, workingTree } from './tree.js'
import { mergeBase, merging, refuseUnresolved } from './update.js'
import { buildingIn, openWorktree, type Prepared, prepareWorktreeLinks } from './worktree.js'

const START_USAGE =
  'wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update] [--settings commit|use|leave] [--guide <name>]'
const NOTE_USAGE = 'wl build note <slug> "<cause>"'
const ANSWER_USAGE =
  'wl build answer <slug> <finding> "<reason>" | wl build answer <slug> <finding> --spec "<what it has to decide>"'
const UNREPRODUCED_USAGE =
  'wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>"'
const USAGE = `${START_USAGE} | wl build finish <slug> | wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] | ${NOTE_USAGE} | ${ANSWER_USAGE} | ${UNREPRODUCED_USAGE} | ${REMOVE_USAGE}`
/** A note is one line a lesson can quote, not a report. */
const NOTE_LIMIT = 300
const DEFAULT_LIMIT = 3

/** Where a build keeps its checkout: where it started, or where a new one belongs. */
const checkoutOf = (root: string, run: RunState) => run.worktree ?? worktreePath(root, run.slug)

/**
 * A base behind origin would build on code that is already out of date: the pull request would
 * conflict with, or quietly undo, work merged since (#99). Without a network the local base is
 * all there is, so a failed fetch is reported and the build goes on.
 */
function refuseStaleBase(root: string, base: string, slug: string, io: Io): void {
  const fetched = fetchBranch(root, base)
  if (!fetched.ok && !fetched.missing)
    io.err(
      `Could not reach origin to compare ${base} (${fetched.detail}); building on the local ${base}.`,
    )
  const behind = commitsBehind(root, base)
  if (behind)
    throw new CliError(
      `${base} is ${behind === 1 ? '1 commit' : `${behind} commits`} behind origin/${base}.`,
      EXIT.refused,
      `ask the person to run git pull --ff-only on ${base}, then wl build start ${slug}.`,
    )
}

async function start(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      limit: { type: 'string' },
      'review-rounds': { type: 'string' },
      'recheck-base': { type: 'boolean' },
      update: { type: 'boolean' },
      settings: { type: 'string' },
      guide: { type: 'string' },
      json: { type: 'boolean' },
    },
    USAGE,
    true,
  )
  const context = loadRun(io, positionals[0], USAGE)
  const { root, store, run } = context
  // A committed build opens again for a follow-up on its own branch, such as after a review of
  // its pull request (#76). It keeps its attempts, its limit and its commits. A spec approved
  // again after the commit, because the follow-up changed a criterion, is a follow-up too (#151).
  const reopening =
    run.phase === 'committed' ||
    run.phase === 'in review' ||
    (run.phase === 'approved' && run.commit !== null)
  requireApprovedSpec(context)
  requireReserved(store, run)
  const selection = values.settings as (typeof SETTINGS_CHOICES)[number] | undefined
  if (selection !== undefined && !SETTINGS_CHOICES.includes(selection))
    throw usageError('--settings takes commit, use or leave.', START_USAGE)
  const selected = chooseSettings(context, io, selection)
  const choice = selected?.choice
  const settings = choice === 'leave' && !run.branch ? committedSettings(root) : configOrNull(root)
  const preferences = repositoryPreferences(root, io.env, settings)
  // A follow-up is new work, so its attempts and its limit start afresh (#83).
  const limit =
    values.limit === undefined
      ? ((reopening ? null : run.limit) ?? attemptLimit(settings) ?? DEFAULT_LIMIT)
      : Number(values.limit)
  const attemptsUsed = reopening ? 0 : run.attempts
  const approvals = run.approvals ?? preferences.approvals.value
  const verify = run.verify ?? verifyLevel(settings)
  if (!Number.isInteger(limit) || limit < 1)
    throw usageError('--limit needs a whole number of attempts, 1 or more.', START_USAGE)
  const rounds = values['review-rounds'] === undefined ? null : Number(values['review-rounds'])
  if (rounds !== null) {
    if (!Number.isInteger(rounds) || rounds < 1)
      throw usageError('--review-rounds needs a whole number of rounds, 1 or more.', START_USAGE)
    if (!run.gate)
      throw new CliError(
        `${run.slug} has no minimum for its review.`,
        EXIT.refused,
        'set one before its build starts, with wl config set review-minimum <1 to 10>.',
      )
    if (!reopening && rounds <= run.gate.used)
      throw new CliError(
        `The review of ${run.slug} already used ${roundsText(run.gate.used)}.`,
        EXIT.refused,
        `give it more with wl build start ${run.slug} --review-rounds ${run.gate.used + 1}.`,
      )
  }
  // Read before anything is created, because an angle that cannot be used has to be corrected first.
  const gate = run.branch || run.gate ? null : buildGate(root, store, io.env)
  const extend = () => {
    if (rounds !== null) appendEvent(store, run.id, root, { type: 'review.extended', rounds })
  }
  if (values.update) extend()
  if (values.update) return startUpdate(context, { reopening, limit }, values.json === true, io)

  const recovered = run.preparing ? clearPreparation(context, run.preparing, false) : false
  const branch = run.branch ?? newBranch(root, run, preferences.branch)
  if (!run.branch) refuseTakenBranch(context, branch)
  const named = run.integrationBase ?? defaultBranch(root)
  const base =
    !run.branch && (io.unattended || io.env[HEADLESS]) && worktreesOn(settings)
      ? startPoint(root, store, named)
      : named
  const guide = io.unattended
    ? null
    : pickGuide({ root, store, env: io.env }, 'build', {
        ...(reopening ? {} : { run: run.id }),
        base: run.base ?? baseCommit(root, base),
        given: values.guide,
        inTurn: Boolean(io.env[HEADLESS]),
      })
  // A new build runs in its own worktree unless the repository turned that off; a build already
  // on the person's checkout stays there, and one in a worktree stays in it (#157).
  if (
    run.worktree !== null ||
    (!run.branch && (worktreesOn(settings) || choice === 'use' || choice === 'leave'))
  ) {
    const started = await startInWorktree(
      context,
      { branch, base, recheck: values['recheck-base'] === true, selected },
      io,
    )
    const changedLimit = run.limit !== null && limit !== run.limit
    if (reopening) appendEvent(store, run.id, root, { type: 'build.reopened', limit })
    else if (!run.branch || changedLimit || started.configCommit || run.phase === 'approved')
      appendEvent(store, run.id, root, {
        type: 'build.started',
        branch,
        base: run.base ?? baseCommit(root, base),
        limit,
        approvals,
        verify,
        worktree: checkoutOf(root, run),
        ...(started.prepared?.setup
          ? {
              setup: {
                command: started.prepared.setup.command,
                seconds: started.prepared.setup.seconds,
              },
            }
          : {}),
        ...(started.configCommit ? { setupCommit: started.configCommit } : {}),
        checks: started.checks,
        ...(gate ? { gate } : {}),
      })
    extend()
    return reportStart(io, values.json === true, {
      context,
      branch,
      limit,
      attemptsUsed,
      reopening,
      approvals,
      verify,
      checks: started.checks,
      configCommit: started.configCommit,
      baseCheck: started.baseCheck,
      worktree: checkoutOf(root, run),
      prepared: started.prepared,
      recovered,
      selected,
      guide,
    })
  }
  const here = currentBranch(root)
  if (here !== branch && here !== base)
    throw new CliError(
      `A build starts from ${base} or resumes on ${branch}, and the current branch is neither.`,
      EXIT.refused,
      `ask the person to switch to ${base}.`,
    )
  // Declaring the checks is setup, not part of the change: when the config is the only pending
  // change, it gets a commit of its own on the build branch instead of riding in the feature.
  const pending = here === branch ? [] : uncommittedPaths(root)
  const declaresChecks = choice === 'commit' && pending.length === 1 && pending[0] === CONFIG_PATH
  if (pending.length && !declaresChecks)
    throw new CliError(
      'There are uncommitted changes.',
      EXIT.refused,
      'ask the person to commit or stash them before the build starts.',
    )
  if (!run.branch && here === base) refuseStaleBase(root, base, run.slug, io)
  const checks = detectOrRefuse(root).checks
  // A resumed build already checked its base when it started.
  const baseCheck = run.branch
    ? null
    : await checkBase(context, checks, io, values['recheck-base'] === true)
  if (declaresChecks && selected) verifyChosenSettings(root, selected)
  const config = declaresChecks ? prepareConfigCommit(root, checks, run.slug, io.env) : null

  // Every refusal is above this line. A refused start leaves the branch and the run's events
  // exactly as they were, so the cause can be fixed and the command run again. Only a commit
  // hook may have changed a file, which it would also have done on a commit made by hand.
  let configCommit: string | null = null
  try {
    const resuming = branchExists(root, branch)
    if (here !== branch)
      git(
        root,
        resuming ? ['switch', '--quiet', branch] : ['switch', '--quiet', '--create', branch],
      )
    configCommit = config ? commitTree(root, config.tree, config.message) : null
    const changedLimit = run.limit !== null && limit !== run.limit
    if (reopening) appendEvent(store, run.id, root, { type: 'build.reopened', limit })
    // A spec approved again during the build sets the run back to approved; resuming records the
    // start again, or the run would stay approved and no check could run (#151).
    else if (!run.branch || changedLimit || configCommit || run.phase === 'approved')
      appendEvent(store, run.id, root, {
        type: 'build.started',
        branch,
        base: run.base ?? baseCommit(root, base),
        limit,
        approvals,
        verify,
        ...(configCommit ? { setupCommit: configCommit } : {}),
        checks,
        ...(gate ? { gate } : {}),
      })
    extend()
  } catch (error) {
    throw asRefusal(
      error,
      `ask the person to look at the repository's state, then run wl build start ${run.slug} again.`,
    )
  }
  return reportStart(io, values.json === true, {
    context,
    branch,
    limit,
    attemptsUsed,
    reopening,
    approvals,
    verify,
    checks,
    configCommit,
    baseCheck,
    worktree: null,
    prepared: null,
    selected,
    guide,
  })
}

/** wl build start --update (#247): the base merged into the build, to check and commit. */
async function startUpdate(
  context: RunContext,
  { reopening, limit }: { reopening: boolean; limit: number },
  json: boolean,
  io: Io,
): Promise<number> {
  const { root, store, run, work } = context
  if (!run.branch || !(reopening || run.phase === 'building'))
    throw new CliError(
      `${run.slug} has no build to update: it is ${run.phase}.`,
      EXIT.refused,
      `start the build with wl build start ${run.slug}.`,
    )
  const update = mergeBase(root, work, run)
  const short = update.base.slice(0, 7)
  if (!update.upToDate) {
    if (reopening) appendEvent(store, run.id, root, { type: 'build.reopened', limit, update: true })
    appendEvent(store, run.id, root, {
      type: 'build.updating',
      base: update.base,
      conflicts: update.conflicts,
    })
  }
  if (work !== root && !update.conflicts.length) {
    const setup = await prepareBuildSetup(context, configOrNull(work), io.env)
    if (setup) io.err(`Setup: ${setup.command} (${setup.seconds}s).`)
  }
  if (json)
    printJson(io, 'wholeloop/build-update@1', {
      run: run.id,
      slug: run.slug,
      branch: run.branch,
      base: { ref: update.target, commit: update.base },
      upToDate: update.upToDate,
      conflicts: update.conflicts,
      reopened: reopening && !update.upToDate,
    })
  else if (update.upToDate)
    io.out(`${run.branch} already contains ${update.target} (${short}). Nothing to merge.`)
  else
    io.out(
      [
        update.conflicts.length
          ? `Merged ${update.target} (${short}) into ${run.branch}, with conflicts in:`
          : `Merged ${update.target} (${short}) into ${run.branch}, with no conflicts.`,
        ...update.conflicts.map((file) => `- ${file}`),
        ...(run.worktree ? [`Building in ${buildingIn(root, run.worktree, io.cwd)}/.`] : []),
        update.conflicts.length
          ? `Next: resolve each file with your editing tool, keeping both changes where they are both meant, and remove every conflict marker. Then run wl check --for ${run.slug}; wl build commit ${run.slug} concludes the merge, and wl pr ${run.slug} pushes it.`
          : `Next: run wl check --for ${run.slug}; wl build commit ${run.slug} concludes the merge, and wl pr ${run.slug} pushes it.`,
      ].join('\n'),
    )
  return EXIT.ok
}

/**
 * The worktree half of wl build start (#157). The person's checkout is never switched and may hold
 * uncommitted changes; only a pending config, which declares the checks, is brought into the
 * build as a commit of its own. A refused new build removes the worktree and branch it created,
 * so the start can be run again as if it had never happened.
 */
async function startInWorktree(
  context: RunContext,
  {
    branch,
    base,
    recheck,
    selected,
  }: { branch: string; base: string; recheck: boolean; selected?: SettingsDecision },
  io: Io,
): Promise<{
  checks: Check[]
  configCommit: string | null
  baseCheck: Awaited<ReturnType<typeof checkBase>> | null
  prepared: Prepared | null
}> {
  const { root, store, run } = context
  if (!run.branch && branchExists(root, base)) refuseStaleBase(root, base, run.slug, io)
  const fresh = !branchExists(root, branch)
  const existed = existsSync(checkoutPath(root, checkoutOf(root, run)))
  if (fresh && existed)
    throw new CliError(
      'The build worktree path already exists.',
      EXIT.refused,
      `inspect it before running wl build start ${run.slug} again.`,
    )
  const prep = fresh
    ? {
        branch,
        worktree: checkoutOf(root, run),
        base: baseCommit(root, base),
        pid: process.pid,
      }
    : null
  if (prep) appendEvent(store, run.id, root, { type: 'build.preparing', ...prep })
  let work: string
  try {
    work = openWorktree(root, run.slug, branch, prep?.base ?? null, checkoutOf(root, run))
  } catch (error) {
    throw asRefusal(
      error,
      `ask the person to look at the repository's state, then run wl build start ${run.slug} again.`,
    )
  }
  const inside: RunContext = { ...context, work }
  try {
    // A worktree made now, new or again for a follow-up, needs what git does not track (#158).
    const declaresChecks =
      !run.branch && selected?.choice === 'commit' && uncommittedPaths(root).includes(CONFIG_PATH)
    if (selected && (declaresChecks || (selected.choice === 'use' && !existed)))
      copySettings(root, work, selected)
    const configInWorktree = configOrNull(work)
    const links = existed
      ? { linked: [], skipped: [] }
      : prepareWorktreeLinks(root, work, configInWorktree)
    const setup = await prepareBuildSetup(inside, configInWorktree, io.env, !existed)
    const prepared = !existed || setup ? { ...links, setup } : null
    const checks = detectOrRefuse(work).checks
    // A resumed build already checked its base when it started.
    const baseCheck = run.branch ? null : await checkBase(inside, checks, io, recheck)
    if (declaresChecks && selected) verifyChosenSettings(work, selected)
    const config = declaresChecks ? prepareConfigCommit(work, checks, run.slug, io.env) : null
    const configCommit = config ? commitTree(work, config.tree, config.message) : null
    return { checks, configCommit, baseCheck, prepared }
  } catch (error) {
    if (prep) {
      try {
        clearPreparation(context, prep, true)
      } catch (cleanup) {
        const failure = asRefusal(error, `wl build start ${run.slug}`)
        const recovery = asRefusal(cleanup, `wl clean ${run.slug} --discard`)
        throw new CliError(
          `${failure.message}\nCleanup: ${recovery.message}`,
          failure.code,
          recovery.next,
        )
      }
    }
    throw error
  }
}

/** What a new worktree was given, one line each, so a slow or missing setup is visible. */
function preparedLines({ setup, linked, skipped }: Prepared): string[] {
  return [
    setup
      ? `Setup: ${setup.command} (${setup.source === 'declared' ? 'declared' : `from ${setup.source}`}, ${setup.seconds}s)`
      : 'Setup: none; declare one with wl config set setup "<command>" if the checks need it.',
    ...(linked.length ? [`Linked: ${linked.join(', ')}`] : []),
    ...(skipped.length ? [`Not linked: ${skipped.join(', ')}`] : []),
  ]
}

function reportStart(
  io: Io,
  json: boolean,
  started: {
    context: RunContext
    branch: string
    limit: number
    attemptsUsed: number
    reopening: boolean
    approvals: string
    verify: string
    checks: Check[]
    configCommit: string | null
    baseCheck: Awaited<ReturnType<typeof checkBase>> | null
    worktree: string | null
    prepared: Prepared | null
    recovered?: boolean
    selected?: SettingsDecision
    guide: PickedGuide | null
  },
): number {
  const { context, branch, limit, attemptsUsed, reopening, approvals, verify, checks } = started
  const { root, store, run } = context
  const { configCommit, baseCheck, worktree, prepared } = started
  const checkout = worktree ? checkoutPath(root, worktree) : root
  const rules = rulesFor(
    checkout,
    io.env,
    'build',
    readRunFile(store, run.id, 'spec.md') ?? run.slug,
    changedRulePaths(checkout, run.base, run.commit),
  )
  const lessons = followLessons(listRuns(store, { repo: root }))
  const files = new Set(lessons.adopted.flatMap(({ file }) => (file ? [file] : [])))
  for (const file of files) {
    if (repositoryFile(checkout, file) === null) continue
    const source = rules.find((rule) => rule.file === file)
    if (source) source.applies = [...(source.applies ?? []), 'adopted lesson']
    else rules.push({ kind: 'guidance', file, applies: ['adopted lesson'] })
  }
  const shared = configCommit
    ? sharedSettings(root, run, configCommit, listRuns(store, { repo: root }))
    : []
  const guide =
    started.guide &&
    guideStart(
      handGuide({ root, store }, run, started.guide),
      started.guide,
      workFile(root, run, GUIDE_FILE, io),
    )
  const payload = {
    run: run.id,
    slug: run.slug,
    branch,
    worktree,
    ...(guide ? { guide: guide.payload } : {}),
    limit,
    attempts: attemptsUsed,
    resumed: Boolean(run.branch),
    ...(started.recovered ? { recovered: true } : {}),
    reopened: reopening,
    configCommit,
    ...(started.selected ? { settingsDecision: started.selected } : {}),
    ...(shared.length ? { sharedSettings: shared } : {}),
    setup: prepared?.setup ?? null,
    linked: prepared?.linked ?? [],
    approvals,
    verify,
    baseline: baseCheck?.baseline ?? null,
    lessons: io.env[HEADLESS] ? headlessLessons(lessons.current) : lessons.current,
    ...rulesPayload(rules),
  }
  noticeAccess(io, root)
  if (json) printJson(io, 'wholeloop/build-start@1', payload)
  else
    io.out(
      [
        ...(started.recovered ? ['Removed the worktree and branch of an interrupted start.'] : []),
        reopening
          ? `Reopened ${run.slug} on ${branch} for a follow-up to ${run.commit?.slice(0, 7)}. Make the change, then check and commit as before; wl pr ${run.slug} pushes it to the ${hostFor(root, io.env, run.pr?.url).change}.`
          : `${run.branch ? 'Resumed' : 'Started'} ${run.slug} on ${branch}.`,
        ...(worktree
          ? [
              `Building in ${buildingIn(root, worktree, io.cwd)}/: edit files there; your checkout is not touched.`,
            ]
          : []),
        ...(prepared ? preparedLines(prepared) : []),
        ...(started.selected?.choice === 'use'
          ? ['Using the chosen settings for checks, leaving them uncommitted.']
          : started.selected?.choice === 'leave'
            ? ['Building without the pending settings.']
            : []),
        ...(configCommit
          ? [
              `Committed ${CONFIG_PATH} on its own as ${configCommit.slice(0, 7)}: ${git(root, ['log', '-1', '--format=%s', configCommit])}.`,
            ]
          : []),
        ...shared.map(
          ({ branch: other }) =>
            `The same settings are committed on ${other}; both ${hostFor(root, io.env, run.pr?.url).change}s show them until one merges.`,
        ),
        `Spec: ${workFile(root, run, 'spec.md', io)}`,
        ...(guide ? [guide.line] : []),
        ...rulesLines(rules),
        `Checks: ${checks.map((check) => check.name).join(', ')}`,
        ...(baseCheck ? [describeBaseline(baseCheck.baseline, baseCheck.reused)] : []),
        `Attempts: ${attemptsUsed} of ${limit} used${reopening ? ' for this follow-up' : ''}. Check with wl check --for ${run.slug}.`,
        `Approvals: ${approvals}`,
        `Verify: ${verify}`,
        ...signalBuildLines(run),
        ...startLines(payload.lessons),
      ].join('\n'),
    )
  return EXIT.ok
}

/**
 * A new build only ever creates its branch. One that already exists, here or on origin, was left
 * by other work, such as an earlier run of the same spec, and is never adopted (#68).
 */
function refuseTakenBranch({ root, store, run }: RunContext, branch: string): void {
  const local = branchExists(root, branch)
  if (!local && !remoteBranchExists(root, branch)) return
  const owner = listRuns(store, { repo: root }).find(
    (other) => other.id !== run.id && other.branch === branch,
  )
  const where = local ? '' : ' on origin'
  throw new CliError(
    `The branch ${branch} already exists${where}${owner ? `, from the earlier run ${owner.id}` : ''}, and this build did not create it.`,
    EXIT.refused,
    `ask the person to remove ${branch}${where} or keep it under another name, or to choose another branch pattern with wl config set branch "<pattern>", then run wl build start ${run.slug} again.`,
  )
}

/** The repository's config, or null when it is missing or unreadable; detection reports why. */
function configOrNull(root: string): Config | null {
  try {
    return readConfig(root)
  } catch {
    return null
  }
}

/** The branch for a new build, from the project's pattern; refuses a name git would reject. */
function newBranch(
  root: string,
  run: RunState,
  rule: { value: string; file: string } | undefined,
): string {
  const pattern = rule?.value ?? DEFAULT_BRANCH_PATTERN
  const name = branchName(pattern, { slug: run.slug, type: run.workType, issue: run.issue })
  const valid = validBranchName(root, name)
  if (!valid)
    throw new CliError(
      `The branch pattern "${pattern}" gives "${name}", which is not a valid branch name.`,
      EXIT.refused,
      `ask the person to fix "branch" in ${rule?.file ?? CONFIG_PATH}.`,
    )
  return valid
}

/**
 * The commit of a changed config, after the repository's commit hooks accepted it. Its message
 * names what changed against the config at HEAD (#247).
 */
function prepareConfigCommit(root: string, checks: Check[], slug: string, env: NodeJS.ProcessEnv) {
  const tree = workingTree(root)
  let before: Record<string, unknown> | null = null
  try {
    before = JSON.parse(git(root, ['show', `HEAD:${CONFIG_PATH}`]))
  } catch {
    // Not committed yet, or not readable at HEAD: the commit declares the checks.
  }
  const message = settingsCommitMessage(before, readConfig(root) ?? {}, checks)
  const hooked = runCommitHooks(
    root,
    tree,
    message,
    {
      retry: `wl build start ${slug}`,
      message: `ask the person to make the commit-msg hook accept this message, or to commit ${CONFIG_PATH} themselves.`,
    },
    env,
  )
  return { tree, message: hooked.message }
}

/**
 * A file of the work, as this step can open it. A headless turn may only read its own checkout,
 * where the work folder is at hand; anyone else gets the path of the file itself.
 */
function workFile(root: string, run: RunState, name: string, io: Io): string {
  const linked = join(WORK_DIR, run.slug, name)
  return io.env[HEADLESS] ? linked : shownPath(root, join(workFolder(root, run.slug), name))
}

/** Writes the change between two trees or commits next to the spec, and returns its path. */
function writeChange(root: string, work: string, slug: string, from: string, to: string): string {
  const file = `${dirname(specPath(root, slug))}/change.diff`
  mkdirSync(dirname(file), { recursive: true })
  const diff = git(work, ['diff', '--stat', '--patch', '--no-renames', from, to])
  writeFileSync(file, diff ? `${diff}\n` : '')
  return file
}

async function finish(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
  const { root, store, run, work } = loadRun(io, positionals[0], USAGE)
  if (!run.branch || !run.base)
    throw new CliError(`No build for ${run.slug}.`, EXIT.refused, `wl build start ${run.slug}`)
  const last = run.lastCheck
  verifyUsedSettings(work, run)
  const current = workingTree(work)
  const changedSince = last ? !checkedTree(last, current) : false
  // Before the commit, the change is what wl build commit would commit, new files included,
  // whatever the branch went through. After it, the change is the build commit itself, so a
  // review that comes later, as under the spec approvals level, still sees it (#69).
  const committed = run.phase === 'committed' || run.phase === 'in review' ? run.commit : null
  const [from, to] = committed
    ? [`${committed}^`, committed]
    : ['HEAD', leavesSettingsUncommitted(run) ? treeWithoutSettings(work, current) : current]
  const changes = treeChanges(work, from, to)
  const others = otherCommits(work, run)
  const attention = attentionBetween(
    work,
    { from, to, files: changes.files },
    readRunFile(store, run.id, 'spec.md') ?? '',
  )
  // Next to the spec, so the review skill reads it without running git (#66). The work folder is never
  // committed.
  const diffFile = writeChange(root, work, run.slug, from, to)
  const reservedNow = reservedStands(store, run)
  const passed = Boolean(last?.passed) && !changedSince && reservedNow
  const launch = passed || committed ? prepareLaunch({ root, store, run }) : null
  const approvals = run.approvals ?? repositoryPreferences(root, io.env).approvals.value
  // A build with a minimum shows the person nothing to approve until its review let it through.
  const standing = passed && !committed ? standingNow(root, run, current) : null
  const held = run.gate && standing && standing !== 'passed' ? { gate: run.gate, standing } : null
  const next =
    !passed || committed || held ? null : approvals === 'spec-and-result' ? 'approve' : 'commit'
  const review = skillInvoker(io.env, root)('wl-review', run.slug)
  // A file that appeared after the last check, such as a temporary fixture left in the project's
  // own folders, is named, so the cause of "changed after the last check" is visible (#84).
  const added =
    last && changedSince
      ? treeChanges(work, last.after ?? last.tree, current)
          .files.filter((file) => file.status === 'A')
          .map((file) => file.path)
      : []
  if (values.json) {
    printJson(io, 'wholeloop/build-finish@2', {
      run: run.id,
      slug: run.slug,
      passed,
      next,
      ...(run.gate && standing
        ? {
            review: {
              ...{ standing, minimum: run.gate.minimum, rounds: run.gate.rounds },
              round: run.gate.reviews.at(-1)?.round ?? 0,
              next: nextLines(run.slug, run.gate, standing),
            },
          }
        : {}),
      changedSinceCheck: changedSince,
      addedSinceCheck: added,
      attempts: run.attempts,
      limit: run.limit,
      lastCheck: last,
      criteria: last?.criteria ?? [],
      diffStat: changes.stat,
      changeFile: diffFile,
      ...(launch ? { launchFile: launch } : {}),
      committed,
      files: changes.files,
      attention,
      otherCommits: others,
      ...(committed || passed ? { skill: review.skill, args: review.args } : {}),
    })
    return passed ? EXIT.ok : EXIT.negative
  }
  const commitCommand = `wl build commit ${run.slug} --message "<subject>"`
  const reviewLine = `For an independent review first, the person can run ${review.command} in a new session; it reads ${workFile(root, run, 'change.diff', io)}.`
  const summary = summaryPath(root, work, run.slug)
  const unwritten = next !== null && 'problems' in readSummary(summary)
  if (unwritten) openSummary(summary)
  const lines = [
    last
      ? `Last check (attempt ${last.attempt} of ${run.limit}): ${last.checks
          .map((check) => `${check.passed ? '✓' : '✗'} ${check.name}`)
          .join('  ')}`
      : `No checks recorded yet. Run wl check --for ${run.slug}.`,
    ...alteredLines(last?.altered),
    ...formatCriteria(last?.criteria ?? []),
    ...(last?.sensitivityProblem ? [last.sensitivityProblem] : []),
    ...(last?.checksChanged ? [checksChangedLine(last.checksChanged)] : []),
    ...(last ? exactLines(last) : []),
    ...(last?.reserved ? reservedLines(last.reserved) : []),
    ...(reservedNow ? [] : [reservedMoved(run.slug).message]),
    ...(changedSince
      ? [
          run.again === current
            ? `An earlier version did not check what the checks themselves changed. Run wl check --for ${run.slug} again. It uses no attempt.`
            : `Files changed after the last check. Run wl check --for ${run.slug} again.`,
          ...(added.length
            ? [
                `New since then: ${added.join(', ')}. A temporary file belongs in ${dirname(workFile(root, run, 'spec.md', io))}/, which is never committed.`,
              ]
            : []),
        ]
      : []),
    changes.stat || (committed ? 'The build commit changes nothing.' : 'No changes to commit.'),
    // What alters the checks was already said, with what it alters.
    ...formatAttention(
      attention.filter(({ path }) => !last?.altered?.some((item) => item.path === path)),
    ),
    ...(unwritten
      ? [
          `Write ${workFile(root, run, SUMMARY, io)} for the reviewer before the commit. The ${hostFor(root, io.env, run.pr?.url).change} begins with it.`,
        ]
      : []),
    ...(launch
      ? [
          `Review the launch drafts in ${launch} before opening the ${hostFor(root, io.env, run.pr?.url).change}.`,
        ]
      : []),
    ...(others.length
      ? [
          'Also on this branch, not made by wl:',
          ...others.map((other) => `  ${other.sha.slice(0, 7)} ${other.subject}`),
        ]
      : []),
    ...(run.gate && standing ? gateReport(run.slug, run.gate, standing) : []),
    ...(held
      ? nextLines(run.slug, held.gate, held.standing).map(
          (line, index) => `${index ? '     ' : 'Next:'} ${line}`,
        )
      : [
          committed
            ? `Committed as ${committed.slice(0, 7)}. The committed change is in ${workFile(root, run, 'change.diff', io)}, for ${review.command} in a new session.`
            : next === 'approve'
              ? `Ready to commit once the person approves: ${commitCommand}\n${reviewLine}`
              : next === 'commit'
                ? `${reviewLine}\nNext: commit now with ${commitCommand} --why "<paragraph>"${io.env[HEADLESS] ? '' : `, then open the ${hostFor(root, io.env, run.pr?.url).change} with wl pr ${run.slug}`}.`
                : 'Not ready to commit.',
        ]),
  ]
  io.out(lines.join('\n'))
  return passed ? EXIT.ok : EXIT.negative
}

/** A headless build ends at its commit. Naming the next command there would lead it to a refusal. */
const STEP_DONE = 'The step is done: end the turn here, and the run goes on by itself.'

async function commit(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      message: { type: 'string' },
      why: { type: 'string' },
      by: { type: 'string' },
      json: { type: 'boolean' },
    },
    USAGE,
    true,
  )
  const context = loadRun(io, positionals[0], USAGE)
  const { store, run, work } = context
  const subject = values.message?.trim() ?? ''
  const reason = withoutAttribution(plain(values.why ?? ''))
  const why = reason.why || null
  const spec = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '')
  const rules = rulesFor(
    work,
    io.env,
    'commit',
    spec.body,
    changedRulePaths(work, run.base, run.lastCheck?.after ?? run.lastCheck?.tree),
  )
  const problem = commitProblem(work, subject, rules)
  if (problem)
    throw new CliError(
      [...rulesLines(rules), problem].join('\n'),
      EXIT.refused,
      `wl build commit ${run.slug} --message "<type>(<scope>): <description>" --why "<paragraph>"`,
    )
  if (run.phase === 'committed' || run.phase === 'in review')
    throw new CliError(`${run.slug} is already committed.`, EXIT.refused, `wl pr ${run.slug}`)
  if (!run.branch || currentBranch(work) !== run.branch)
    throw new CliError(
      `${run.slug} is built on ${run.branch ?? 'its own branch'}, not on the current branch.`,
      EXIT.refused,
      `wl build start ${run.slug}`,
    )
  // Nothing to commit is a good end for a follow-up that only answered its findings.
  if (openFollowUp(run) && run.commit && workingTree(work) === run.committedTree) {
    if (!keepCommit(context))
      throw new CliError(
        `Nothing changed for ${run.slug}, and a review finding has no answer yet.`,
        EXIT.negative,
        `change the code for it, or run ${ANSWER_USAGE.replace('<slug>', run.slug)}.`,
      )
    if (values.json)
      printJson(io, 'wholeloop/build-commit@1', {
        run: run.id,
        slug: run.slug,
        commit: run.commit,
        recovered: true,
        hooks: [],
      })
    else
      io.out(
        `Kept ${run.commit.slice(0, 7)}: every finding has an answer and nothing changed.${io.env[HEADLESS] ? ` ${STEP_DONE}` : ''}`,
      )
    return EXIT.ok
  }
  const last = run.lastCheck
  if (!last?.passed) {
    const failed = (last?.criteria ?? []).filter((criterion) => criterion.status === 'failed')
    throw new CliError(
      last?.sensitivityProblem ??
        (failed.length && last?.checks.every((check) => check.passed)
          ? `The checks for ${run.slug} passed, but a criterion did not: ${failed.map((criterion) => criterion.text).join('; ')}.`
          : last?.ignored?.needed
            ? ignoredLine(last.ignored)
            : last?.reserved?.failed.length
              ? `The checks for ${run.slug} passed, but a reserved one did not: ${last.reserved.failed.join('; ')}.`
              : `The last recorded check for ${run.slug} did not pass.`),
      EXIT.refused,
      `fix the cause, then run wl check --for ${run.slug}`,
    )
  }
  refuseUnresolved(work, run)
  requireReserved(store, run)
  verifyUsedSettings(work, run)
  const tree = workingTree(work)
  if (!checkedTree(last, tree))
    throw new CliError(
      'Files changed after the last check.',
      EXIT.refused,
      `wl check --for ${run.slug}`,
    )
  requireReviewed(context, tree, io.env)
  const summary = summaryFor(context, io)
  const approval =
    io.env[HEADLESS] &&
    (run.approvals === 'spec-and-result' ||
      approvalRestriction(context.root, io.env, 'result') ||
      approvalRestriction(work, io.env, 'result'))
  const asked = [readRun(store, run.id), context.root, io.env, tree, 'build'] as const
  const delegated = approval
    ? policyDecides(values.by, context, io.env, 'result', () => answeredHeadless(...asked))
    : actor(values.by)
  // Their words can say what to change, so they are no approval of what they said is not met.
  const unmet = io.env[HEADLESS]
    ? criteriaStop(
        run.slug,
        personCriteria(run, readRunFile(store, run.id, 'spec.md') ?? '').filter(
          ({ met }) => met === false,
        ),
      )
    : null
  if (unmet) throw new CliError(unmet.message, EXIT.refused, unmet.next)
  const heard = approval && !delegated ? requireHeadlessReply(...asked) : undefined
  const grant =
    delegated || io.env[HEADLESS] ? authorize(context, io, delegated ? 'result' : 'build') : null
  if (grant && leavesSettingsUncommitted(run))
    ask('A build using uncommitted settings needs the person to record the commit.')
  if (grant) checkedDiff(context, io, grant, tree)
  const policy =
    grant && delegated
      ? proof(grant, 'result', reviewedTree(context, tree, grant, io.env))
      : undefined
  const audit = { ...(policy ? { policy } : {}), ...(heard ? { heard } : {}) }
  // A merge of the base is committed even when its tree is unchanged: the second parent is what
  // makes the pull request mergeable again (#247).
  const committedTree = leavesSettingsUncommitted(run) ? treeWithoutSettings(work, tree) : tree
  if (!merging(work) && treeOf(work, headCommit(work)) === committedTree) {
    // HEAD already holds exactly the tree that passed. With the same subject, it is the commit
    // a previous call made before it could record it, so record it instead of committing twice.
    if (git(work, ['log', '-1', '--format=%s']) !== subject)
      throw new CliError(
        `Nothing to commit: the build of ${run.slug} has no changes.`,
        EXIT.refused,
        'ask the person whether the build still needs a change.',
      )
    return recordCommit(io, context, headCommit(work), why, values.json, true, rules, [], {
      ...audit,
      summary,
    })
  }
  const keeps = keepsAttribution(readConfig(work), readUserConfig(store))
  // What the commit keeps was not left out, so it is not reported either.
  const leftOut = keeps
    ? reason.signed.filter((line) => !/^co-authored-by:/i.test(line))
    : reason.signed
  const message = commitMessage({
    subject,
    why: why ?? spec.sections.get('Goal') ?? '',
    checks: last.checks.map((check) => check.name),
    attempt: last.attempt,
    limit: run.limit ?? last.attempt,
    basePassed: run.baseline?.passed ?? null,
    issue: run.issue,
    trackerReference:
      trackerReference(context.root, io.env, run.tracker) ??
      (run.partOf
        ? publishedReference(run, listRuns(context.store, { repo: context.root }))
        : undefined),
    followUp: run.commit,
    feedback: run.hostFeedback?.comments.map(({ id }) => id),
    coAuthors: keeps ? reason.coAuthors : [],
  })
  const hooked = runCommitHooks(
    work,
    tree,
    message,
    {
      retry: `wl check --for ${run.slug}`,
      message: `wl build commit ${run.slug} --message "<a subject the hook accepts>" --why "<paragraph>"`,
    },
    io.env,
    committedTree,
  )
  if (grant && activePolicy(store, context.root).id !== grant.id)
    ask('The policy changed before the commit.')
  const sha = commitTree(work, committedTree, hooked.message)
  return recordCommit(
    io,
    context,
    sha,
    why,
    values.json,
    false,
    rules,
    hooked.hooks,
    { ...audit, summary },
    leftOut,
  )
}

/**
 * What the pull request begins with. A run waits for it, because nobody else will write it. A person
 * can commit without one, and the pull request then shows the reason of the commit.
 */
function summaryFor({ root, work, run }: RunContext, io: Io): string | undefined {
  const file = summaryPath(root, work, run.slug)
  const read = readSummary(file)
  if ('text' in read) return read.text
  if (!io.env[HEADLESS]) return undefined
  openSummary(file)
  // Its own exit code keeps the turn going: the model can write it and commit again.
  throw new CliError(
    `The summary for the reviewer in ${workFile(root, run, SUMMARY, io)} is not ready: ${read.problems.join('; ')}.`,
    EXIT.negative,
    'write that file, change no other, and run the same commit again.',
  )
}

/** Refuses files that their review did not let through, whoever asks for the commit (#523). */
function requireReviewed({ root, run }: RunContext, tree: string, env: NodeJS.ProcessEnv) {
  const { gate } = run
  const standing = standingNow(root, run, tree)
  if (!gate || !standing || standing === 'passed') return
  const message = {
    review: `The files of ${run.slug} need a review that reaches ${gate.minimum} before their commit.`,
    correct: `The review of ${run.slug} did not reach its minimum.`,
    stopped: stopText(gate),
  }[standing]
  // In a run the review is the next step of wl, so a model that comes early did nothing wrong.
  if (env[HEADLESS])
    throw new CliError(message, EXIT.negative, 'end the turn here. The run goes on by itself.')
  throw new CliError(message, EXIT.refused, nextLines(run.slug, gate, standing).join('\n      '))
}

function recordCommit(
  io: Io,
  { root, store, run }: RunContext,
  sha: string,
  why: string | null,
  json: boolean | undefined,
  recovered: boolean,
  rules: RepositoryRule[],
  hooks: HookName[] = [],
  { summary, ...audit }: { policy?: PolicyDecision; heard?: 'yes'; summary?: string } = {},
  leftOut: string[] = [],
): number {
  const { policy } = audit
  const committed: NewEvent = {
    type: 'build.committed',
    ...audit,
    commit: sha,
    tree: treeOf(root, sha),
    ...(why ? { why } : {}),
    ...(hooks.length ? { hooks } : {}),
    ...(io.env[ISOLATED] ? { environment: io.env[ISOLATED] } : {}),
    ...(run.hostFeedback?.comments.length
      ? { feedback: run.hostFeedback.comments.map(({ id }) => id) }
      : {}),
  }
  const cost = buildCost(store, run, io.env, fullEvent(run.id, root, committed))
  if (summary) writeRunFile(store, run.id, SUMMARY, summary)
  appendEvent(store, run.id, root, { ...committed, ...cost })
  if (json)
    printJson(io, 'wholeloop/build-commit@1', {
      run: run.id,
      slug: run.slug,
      commit: sha,
      recovered,
      hooks,
      ...(leftOut.length ? { leftOut } : {}),
      ...(policy ? { policy } : {}),
      ...rulesPayload(rules),
    })
  else
    io.out(
      [
        `${recovered ? 'Recorded the existing commit' : 'Committed'} ${sha.slice(0, 7)} on ${run.branch}. ${io.env[HEADLESS] ? STEP_DONE : `Open a ${hostFor(root, io.env, run.pr?.url).change} with wl pr ${run.slug}.`}`,
        ...rulesLines(rules),
        ...(leftOut.length
          ? [`Left out of the commit (attribution is drop): ${leftOut.join(' · ')}`]
          : []),
        ...(policy ? [decisionLine(policy)] : []),
        ...(hooks.length
          ? [`The repository's ${hooks.join(' and ')} hook${hooks.length > 1 ? 's' : ''} passed.`]
          : []),
      ].join('\n'),
    )
  return EXIT.ok
}

/**
 * Records why the build had to fix its own check (#116). wl cannot tell a failure caused by the
 * change from one caused by the command checking it; the agent can, at the moment it fixes the
 * command, and the next build in the repository can only avoid the cause if it was written down.
 */
async function note(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, NOTE_USAGE, true)
  const text = positionals[1]?.trim() ?? ''
  if (!text || positionals.length > 2)
    throw usageError('Give the cause as one quoted line after the slug.', NOTE_USAGE)
  if (text.includes('\n') || text.length > NOTE_LIMIT)
    throw usageError(`A note is one line of at most ${NOTE_LIMIT} characters.`, NOTE_USAGE)
  const { root, store, run } = loadRun(io, positionals[0], NOTE_USAGE)
  if (run.phase !== 'building' && run.phase !== 'blocked')
    throw new CliError(
      `${run.slug} is ${run.phase}: a note is recorded while building, before its commit.`,
      EXIT.refused,
      run.branch
        ? 'record a note during a build, before wl build commit.'
        : `wl build start ${run.slug}`,
    )
  appendEvent(store, run.id, root, { type: 'build.noted', note: text })
  if (values.json)
    printJson(io, 'wholeloop/build-note@1', { run: run.id, slug: run.slug, note: text })
  else io.out(`Noted for ${run.slug}: ${text}`)
  return EXIT.ok
}

/** The way out of a correction that would be a guess: what was tried, and what somebody has to find. */
async function unreproduced(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, tried: { type: 'string' }, missing: { type: 'string' } },
    UNREPRODUCED_USAGE,
    true,
  )
  const line = (name: 'tried' | 'missing') => {
    const text = values[name]?.trim().replace(/\s+/g, ' ') ?? ''
    if (!text || text.length > NOTE_LIMIT)
      throw usageError(
        `Give --${name} one line of at most ${NOTE_LIMIT} characters.`,
        UNREPRODUCED_USAGE,
      )
    return /[.!?]$/.test(text) ? text : `${text}.`
  }
  if (positionals.length > 1) throw usageError('Name one slug.', UNREPRODUCED_USAGE)
  const found = { tried: line('tried'), missing: line('missing') }
  const { root, store, run } = loadRun(io, positionals[0], UNREPRODUCED_USAGE)
  if (!run.signal || run.commit || (run.phase !== 'building' && run.phase !== 'blocked'))
    throw new CliError(
      'Only the first build of a signal can end because its failure could not be reproduced.',
      EXIT.refused,
      `see where the work is with wl status ${run.slug}.`,
    )
  appendEvent(store, run.id, root, { type: 'build.unreproduced', found })
  if (values.json)
    printJson(io, 'wholeloop/build-unreproduced@1', { run: run.id, slug: run.slug, ...found })
  else io.out(`${unreproducedText(run, found)} End the turn here.`)
  return EXIT.ok
}

/**
 * Records why the build leaves the code as it is for a finding of the model's review (#437). The
 * next review and the person read the reason, so a finding is never dropped in silence.
 */
async function answer(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, spec: { type: 'string' } },
    ANSWER_USAGE,
    true,
  )
  const number = Number(positionals[1])
  const spec = values.spec !== undefined
  const reason = (values.spec ?? positionals[2])?.trim() ?? ''
  if (!reason || positionals.length > (spec ? 2 : 3))
    throw usageError('Give the number of the finding and one quoted reason.', ANSWER_USAGE)
  if (reason.includes('\n') || reason.length > NOTE_LIMIT)
    throw usageError(`A reason is one line of at most ${NOTE_LIMIT} characters.`, ANSWER_USAGE)
  const { root, store, run } = loadRun(io, positionals[0], ANSWER_USAGE)
  const gate = heldGate(run)
  const review = gate?.used ? gate.reviews.at(-1) : openFollowUp(run)
  if (!review)
    throw new CliError(
      `The build of ${run.slug} has no review findings to answer.`,
      EXIT.negative,
      `see the build with wl build finish ${run.slug}.`,
    )
  if (!review.findings[number - 1])
    throw usageError(`Name a finding from 1 to ${review.findings.length}.`, ANSWER_USAGE)
  // A review that only advises holds nothing back, so its reports show the reason and the build goes on.
  const wants = spec && Boolean(gate?.used)
  const next = !wants
    ? undefined
    : io.env[HEADLESS]
      ? 'end the turn. wl takes it to the plan or to the person.'
      : `show the person this finding and your reason. They can change the spec, and then you run wl plan check ${run.slug} and wl plan approve ${run.slug}. Or they say what to do under this one.`
  appendEvent(store, run.id, root, {
    type: 'build.answered',
    finding: number,
    reason,
    ...(wants ? { spec: true } : {}),
  })
  if (values.json)
    printJson(io, 'wholeloop/build-answer@1', {
      run: run.id,
      slug: run.slug,
      finding: number,
      reason,
      ...(wants ? { spec: true } : {}),
      ...(next ? { next } : {}),
    })
  else
    io.out(
      wants
        ? `Finding ${number} of ${review.findings.length} for ${run.slug} needs another spec.\nNext: ${next}`
        : `Answered finding ${number} of ${review.findings.length} for ${run.slug}.`,
    )
  return EXIT.ok
}

export const buildCommand: Command = {
  summary: 'Start, finish or commit the build of an approved spec',
  usage: USAGE.split(' | '),
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'finish') return finish(rest, io)
    if (sub === 'commit') return commit(rest, io)
    if (sub === 'note') return note(rest, io)
    if (sub === 'answer') return answer(rest, io)
    if (sub === 'unreproduced') return unreproduced(rest, io)
    if (sub === 'remove') return remove(rest, io)
    throw usageError('Choose start, finish, commit, note, answer, unreproduced or remove.', USAGE)
  },
}
