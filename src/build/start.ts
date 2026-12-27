// Starts a build in its own checkout, or brings an earlier one up to date with its base.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  attemptLimit,
  type Check,
  CONFIG_PATH,
  type Config,
  readConfig,
  verifyLevel,
  worktreesOn,
} from '../check/config.js'
import { detectOrRefuse } from '../check/report.js'
import { GUIDE_FILE, guideStart, handGuide, type PickedGuide, pickGuide } from '../guides/give.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { followLessons } from '../learn/adopted.js'
import { headlessLessons, startLines } from '../learn/lessons.js'
import { branchName, DEFAULT_BRANCH_PATTERN } from '../plan/naming.js'
import { requireReserved } from '../plan/reserved.js'
import { HEADLESS } from '../policy/policy.js'
import { roundsText } from '../review/gate.js'
import { repositoryFile } from '../rules/files.js'
import { repositoryPreferences, rulesFor, rulesLines, rulesPayload } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { buildGate } from '../run/clients.js'
import { parse } from '../shared/args.js'
import { asRefusal, CliError, EXIT, usageError } from '../shared/errors.js'
import {
  baseCommit,
  branchExists,
  commitsBehind,
  currentBranch,
  defaultBranch,
  fetchBranch,
  git,
  remoteBranchExists,
  uncommittedPaths,
  validBranchName,
} from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { signalBuildLines } from '../signals/proof.js'
import type { RunState } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { checkoutPath, shownPath, WORK_DIR, workFolder, worktreePath } from '../workspace/paths.js'
import { checkBase, describeBaseline } from './baseline.js'
import { loadRun, type RunContext, requireApprovedSpec } from './context.js'
import { runCommitHooks } from './hooks.js'
import { clearPreparation } from './preparation.js'
import { REMOVE_USAGE } from './remove.js'
import {
  chooseSettings,
  committedSettings,
  copySettings,
  SETTINGS_CHOICES,
  type SettingsDecision,
  verifyChosenSettings,
} from './settings-choice.js'
import { settingsCommitMessage } from './settings-commit.js'
import { prepareBuildSetup } from './setup.js'
import { sharedSettings } from './shared-settings.js'
import { startPoint } from './start-point.js'
import { commitTree, workingTree } from './tree.js'
import { mergeBase } from './update.js'
import { buildingIn, openWorktree, type Prepared, prepareWorktreeLinks } from './worktree.js'

const START_USAGE =
  'wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update] [--settings commit|use|leave] [--guide <name>]'

export const NOTE_USAGE = 'wl build note <slug> "<cause>"'

export const ANSWER_USAGE =
  'wl build answer <slug> <finding> "<reason>" | wl build answer <slug> <finding> --spec "<what it has to decide>"'

export const UNREPRODUCED_USAGE =
  'wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>"'

export const USAGE = `${START_USAGE} | wl build finish <slug> | wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] | ${NOTE_USAGE} | ${ANSWER_USAGE} | ${UNREPRODUCED_USAGE} | ${REMOVE_USAGE}`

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

export async function start(args: string[], io: Io): Promise<number> {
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
export function workFile(root: string, run: RunState, name: string, io: Io): string {
  const linked = join(WORK_DIR, run.slug, name)
  return io.env[HEADLESS] ? linked : shownPath(root, join(workFolder(root, run.slug), name))
}
