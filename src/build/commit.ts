// Commits exactly what passed its checks, once whoever decides has accepted it.
import { readConfig } from '../check/config.js'
import { criteriaStop, personCriteria } from '../confirm/standing.js'
import { trackerReference } from '../plan/issue.js'
import { requireReserved } from '../plan/reserved.js'
import type { Spec } from '../plan/spec.js'
import { parseSpec } from '../plan/spec.js'
import {
  actor,
  authorize,
  checkedDiff,
  policyDecides,
  proof,
  reviewedTree,
} from '../policy/decision.js'
import { activePolicy, approvalRestriction, ask, HEADLESS } from '../policy/policy.js'
import { openSummary, readSummary, SUMMARY, summaryPath } from '../pr/summary.js'
import { publishedReference } from '../publication/reference.js'
import { stopText } from '../review/gate.js'
import { nextLines } from '../review/gate-lines.js'
import { needsQa, standingNow } from '../review/round.js'
import { commitProblem } from '../rules/commit.js'
import { rulesFor, rulesLines } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { answeredHeadless, requireHeadlessReply } from '../run/guard.js'
import { keepCommit, openFollowUp } from '../run/review.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT } from '../shared/errors.js'
import { currentBranch, git, headCommit, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { checkedTree } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readRun, readRunFile, readUserConfig } from '../state/store.js'
import { keepsAttribution, withoutAttribution } from './attribution.js'
import { loadRun, type RunContext } from './context.js'
import { ignoredLine } from './exact.js'
import { runCommitHooks } from './hooks.js'
import { commitMessage, plain } from './message.js'
import { recordCommit, reportKept } from './record-commit.js'
import { leavesSettingsUncommitted, verifyUsedSettings } from './settings-choice.js'
import { commitTree, treeWithoutSettings, workingTree } from './tree.js'
import { merging, refuseUnresolved } from './update.js'
import { ANSWERS, USAGE } from './usage.js'
import { workFile } from './work-file.js'

/**
 * `wl build commit`. Refuses when the files are not exactly the ones that passed, when nobody who
 * can decide has accepted them, or when a review holds them back.
 */
export async function commit(args: string[], io: Io): Promise<number> {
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
  // A badly written argument and no refusal, so a model alone can write it again in its turn.
  if (problem)
    throw new CliError(
      [...rulesLines(rules), problem].join('\n'),
      EXIT.usage,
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
        `change the code for it, or run ${ANSWERS.replaceAll(' [--json]', '').replace('<slug>', run.slug)}.`,
      )
    return reportKept(io, run, run.commit, values.json)
  }
  const last = requirePassed(run)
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
  const { grant, audit } = accept(context, values.by, tree, io)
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
  const { message, leftOut } = messageOf(context, { subject, why, reason, spec, last }, io)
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

type Check = NonNullable<RunState['lastCheck']>

/** The last check, when it passed. A commit is only made of what it saw. */
function requirePassed(run: RunState): Check {
  const last = run.lastCheck
  if (last?.passed) return last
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

/** Who accepts the result: the policy, or the person with an answer that wl heard. */
function accept(context: RunContext, by: string | undefined, tree: string, io: Io) {
  const { store, run, work } = context
  const approval =
    io.env[HEADLESS] &&
    (run.approvals === 'spec-and-result' ||
      approvalRestriction(context.root, io.env, 'result') ||
      approvalRestriction(work, io.env, 'result'))
  const asked = [readRun(store, run.id), context.root, io, tree, 'build'] as const
  const delegated = approval
    ? policyDecides(by, context, io.env, 'result', () => answeredHeadless(...asked))
    : actor(by)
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
  return { grant, audit }
}

/** The message of the commit, and what the setting of attribution left out of it. */
function messageOf(
  { root, store, run, work }: RunContext,
  { subject, why, reason, spec, last }: Said,
  io: Io,
) {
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
      trackerReference(root, io.env, run.tracker) ??
      (run.partOf ? publishedReference(run, listRuns(store, { repo: root })) : undefined),
    followUp: run.commit,
    feedback: run.hostFeedback?.comments.map(({ id }) => id),
    coAuthors: keeps ? reason.coAuthors : [],
  })
  return { message, leftOut }
}

interface Said {
  subject: string
  why: string | null
  reason: ReturnType<typeof withoutAttribution>
  spec: Spec
  last: Check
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
  if (standing && needsQa(run, tree)) {
    const next =
      standing === 'correct' || standing === 'stopped'
        ? `wl build finish ${run.slug}`
        : `wl qa run ${run.slug}`
    throw new CliError(
      `QA still holds these files of ${run.slug}.`,
      env[HEADLESS] ? EXIT.negative : EXIT.refused,
      env[HEADLESS] ? 'end the turn here. The run continues by itself.' : next,
    )
  }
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
