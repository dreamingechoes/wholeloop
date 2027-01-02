// A controller can die in the middle of a step. This takes its run back to the last recorded state:
// it stops the client left behind, measures its turn, restores the checkout and adopts what Git and
// the host already have. Whatever it cannot settle safely parks the run for the person.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { AgentEnvironmentError, agentEnvironment } from '../agent/environment.js'
import { sessionEntries } from '../agent/records.js'
import { endLeftovers } from '../agent/turn.js'
import { commit } from '../build/commit.js'
import { loadRun, type RunContext } from '../build/context.js'
import { leavesSettingsUncommitted } from '../build/settings-choice.js'
import { treeWithoutSettings, workingTree } from '../build/tree.js'
import type { headlessStop, headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { measure } from '../cost/steps.js'
import { hostFor } from '../hosts/index.js'
import { checkedDiff, reviewedTree } from '../policy/decision.js'
import { approvalRestriction, type Policy } from '../policy/policy.js'
import { pullRequest } from '../pr/open.js'
import { recoverQa } from '../review/qa-read.js'
import { findReview } from '../review/records.js'
import { settleAngles } from '../review/run-angles.js'
import { systemClock } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git, revision, uncommittedPaths } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { stopGroup } from '../shared/processes.js'
import { readQa, saveQa } from '../state/qa.js'
import { checkedTree, type RunState } from '../state/run-state.js'
import { takeEnded } from '../state/running.js'
import { appendEvent, closePartialEvent, readRun, takeRepositoryTask } from '../state/store.js'
import { checkoutPath } from '../workspace/paths.js'
import { settleCut } from './after-cut.js'
import { turnOfAngle } from './angles.js'
import { buildChoice, type Choice } from './choice.js'
import { buildLevel } from './escalation.js'
import {
  answerInUse,
  DELIVERED,
  latest,
  type Of,
  openAttempt,
  REVIEWED,
  WRITTEN,
} from './interruption.js'
import { environmentProblem, untilSolved } from './project-problem.js'
import { restoreWorkFiles } from './work-files.js'

type Stop = Value<typeof headlessStop>
type Turn = Value<typeof headlessTurn>

const USAGE = 'wl run <slug>'

const isEnded = ({ type }: { type: string }) => type === 'headless.ended'

/** A step that wl runs by itself reserves no tokens, and has no session to measure. */
const usesModel = (opened: Of<'headless.turn-started'>) => opened.reserved.tokens > 0

/** Measure the interrupted turn from the client's own record, or count all it was allowed. */
function measureTurn(
  { root, store, run, work }: RunContext,
  io: Io,
  opened: Of<'headless.turn-started'>,
  /** When wl stopped it, or undefined when it ended by itself. */
  stoppedAt: number | undefined,
): Turn {
  // Read again, because the client could record more until it was stopped.
  const events = readRun(store, run.id)
  const during = events.slice(events.map(({ type }) => type).lastIndexOf(opened.type) + 1)
  const own = during.filter(({ type }) => !/^(?:headless|factory)\./.test(type))
  const attempt = events.slice(openAttempt(events))
  const using = latest(attempt, 'headless.started')
  const choice: Partial<Choice> | undefined =
    opened.step === 'pull request'
      ? undefined
      : opened.review
        ? (opened.using ?? using?.steps?.review)
        : opened.step === 'build' && using?.steps
          ? buildChoice(using.steps, buildLevel(run))
          : (using?.steps?.[opened.step] ?? using)
  // An answer belongs to the start and the step it was given for. A later one may run in another
  // client, and a turn without a conversation is better than one with a conversation of others.
  const replied =
    opened.review ||
    attempt.some((event) => event.type === 'headless.turn' && event.turn.step !== opened.step)
      ? undefined
      : latest(attempt, 'headless.replied')?.conversation
  const session =
    latest(during, 'headless.conversation')?.conversation ??
    replied ??
    own
      .slice()
      .reverse()
      .find((event) => event.session)?.session
  const from = Date.parse(opened.at)
  const now = Date.now()
  let entries: ReturnType<typeof sessionEntries> = null
  try {
    entries =
      (session &&
        sessionEntries(session.client, session.id, {
          home: io.env.HOME || homedir(),
          cwd: opened.step === 'plan' ? planFolder(root, run) : work,
          root,
          env: io.env,
        })) ||
      null
  } catch {
    // An unreadable record counts the reserved share, as a missing one does.
  }
  const inTurn = entries?.filter(({ at }) => Date.parse(at) >= from && Date.parse(at) <= now) ?? []
  const readable = inTurn.some(({ usage }) => usage)
  // A client that ended by itself spent no time after the last thing it recorded.
  const last = Math.max(from, ...[...inTurn, ...during].map(({ at }) => Date.parse(at)))
  const seconds = Math.max(1, Math.ceil(((stoppedAt ?? last) - from) / 1000))
  const recorded = own.map(({ type }) => type)
  if (!usesModel(opened))
    return { step: opened.step, at: opened.at, seconds, tokens: 0, recorded, interrupted: true }
  return {
    step: opened.step,
    ...(opened.review ? { review: opened.review } : {}),
    ...(opened.reserves ? { reserves: opened.reserves } : {}),
    ...(opened.insteadOf ? { insteadOf: opened.insteadOf } : {}),
    at: opened.at,
    seconds: readable ? seconds : opened.reserved.seconds,
    tokens: readable
      ? measure(inTurn, { from, to: now + 1 }).tokens.output
      : opened.reserved.tokens,
    ...(readable ? {} : { allowance: true as const }),
    recorded,
    interrupted: true,
    ...(session ? { session } : {}),
    ...(choice?.client ? { client: choice.client, model: choice.model ?? null } : {}),
  }
}

const planFolder = (root: string, run: RunState) =>
  run.planningWorktree ? checkoutPath(root, run.planningWorktree) : root

/** The host could not be asked now, which says nothing about the run. It is tried again later. */
class Unreachable extends CliError {}
/** Raised to park the run. The words are for the person, like those of any other stop. */
class Unsettled extends CliError {}
const park = (message: string, next: string): never => {
  throw new Unsettled(message, EXIT.refused, next)
}

const reviewed = (context: RunContext, tree: string, grant: Policy, env: NodeJS.ProcessEnv) => {
  const { run } = context
  try {
    reviewedTree(context, run.lastCheck?.after ?? run.lastCheck?.tree ?? tree, grant, env)
    return true
  } catch {
    return false
  }
}

/** Record a commit that was made but not recorded, when it is exactly what passed the checks. */
async function adoptCommit(context: RunContext, io: Io, grant: Policy): Promise<string[]> {
  const { root, store, run, work } = context
  if (!run.branch || !run.base) return []
  const head = revision(root, `refs/heads/${run.branch}`)
  const known = run.commit ?? run.setupCommits.at(-1) ?? run.base
  if (!head || head === known) return []
  const tree = revision(root, `${head}^{tree}`)
  // A reworded commit keeps the tree that was checked, and wl pr accepts it (#31).
  if (run.phase === 'committed' && tree === run.committedTree) return []
  const last = run.lastCheck
  const parent = revision(root, `${head}^1`)
  const passed = last?.after ?? last?.tree
  const expected =
    passed && leavesSettingsUncommitted(run) ? treeWithoutSettings(work, passed) : passed
  const short = head.slice(0, 7)
  const next = `inspect ${run.branch}, then continue with wl run ${run.slug}.`
  if (!last?.passed || !tree || parent !== known || tree !== expected)
    return park(
      `${run.branch} has the unrecorded commit ${short}, which does not match the checked tree.`,
      next,
    )
  const restricted =
    approvalRestriction(root, io.env, 'result') ?? approvalRestriction(work, io.env, 'result')
  let approved = false
  let delegated = false
  if (run.approvals === 'spec-and-result' || restricted) {
    const events = readRun(store, run.id)
    const reply = answerInUse(events) && latest(events, 'headless.replied')
    approved = Boolean(reply?.fingerprint && checkedTree(last, reply.fingerprint))
    delegated =
      !approved &&
      !restricted &&
      grant.points.includes('result') &&
      reviewed(context, tree, grant, io.env)
    if (!approved && !delegated)
      return park(
        `${run.branch} has the unrecorded commit ${short}. It matches the checked tree, but nothing records its approval.`,
        next,
      )
  }
  const message = git(root, ['log', '-1', '--format=%B', head]).split('\n\n')
  const why = message[1]?.replace(/\s+/g, ' ').trim()
  await quietly(io, (quiet) =>
    commit(
      [
        run.slug,
        '--message',
        message[0] ?? '',
        ...(why ? ['--why', why] : []),
        ...(delegated ? ['--by', 'policy'] : []),
      ],
      quiet,
    ),
  )
  return [
    `Recorded the commit ${short}, which matches the checked tree${approved ? ' that the person approved' : ''}.`,
  ]
}

/** Record a pull request that was opened but not recorded, when it shows the recorded commit. */
async function adoptPullRequest(context: RunContext, io: Io): Promise<string[]> {
  const { root, run } = context
  if (run.phase !== 'committed' || run.pr || !run.branch) return []
  const host = hostFor(root, io.env)
  let open: ReturnType<typeof host.listOpen>[number] | undefined
  let headRefOid: string | undefined
  try {
    host.requireAuth()
    open = host.listOpen(run.branch)[0]
    if (!open) return []
    headRefOid = host.view(open.url, ['headRefOid'], 20_000).headRefOid
  } catch {
    throw new Unreachable(
      `${host.cli} could not show whether ${run.branch} has a ${host.change}.`,
      EXIT.refused,
      `try wl run ${run.slug} again.`,
    )
  }
  if (headRefOid !== revision(root, `refs/heads/${run.branch}`))
    return park(
      `The ${host.change} ${open.url} is open for ${run.branch}, but it does not show the checked commit.`,
      `inspect it, then continue with wl run ${run.slug}.`,
    )
  await quietly(io, (quiet) => pullRequest([run.slug, '--no-wait'], quiet))
  return [`Recorded the ${host.change} ${open.url}, which was already open.`]
}

/** The same commands the client would use, so an adopted result passes the same checks. */
async function quietly(io: Io, command: (quiet: Io) => unknown) {
  try {
    await command({ ...io, out() {}, err() {} })
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return park(error.message, error.next ?? 'inspect the recorded work.')
  }
}

/** What the turn left in its checkout has to be something the policy lets the next one build on. */
function inspectChanges(context: RunContext, io: Io, grant: Policy, plan: boolean) {
  const { root, run, work } = context
  const folder = plan ? planFolder(root, run) : work
  if (folder === root || !existsSync(folder)) return
  const lock = resolve(folder, git(folder, ['rev-parse', '--git-path', 'index.lock']))
  if (existsSync(lock))
    park(
      'An interrupted Git command left its lock in the checkout.',
      `remove ${lock} once no Git command is running, then continue with wl run ${run.slug}.`,
    )
  const [path] = plan ? uncommittedPaths(folder) : []
  if (path)
    park(
      `The interrupted plan changed ${path}, outside the spec.`,
      `review ${folder}, then continue with wl run ${run.slug}.`,
    )
  if (plan || !run.branch || !run.base || (run.phase !== 'building' && run.phase !== 'blocked'))
    return
  try {
    checkedDiff(context, io, grant, workingTree(work))
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    park(error.message, `review ${work}, then continue with wl run ${run.slug}.`)
  }
}

/**
 * Settle a run whose controller is gone. Returns the stop when it was parked, and null when there
 * was nothing to settle or the run can go on. Doing it again changes nothing, so a controller that
 * dies here is recovered like any other.
 */
export async function recoverRun(slug: string, io: Io, grant: Policy): Promise<Stop | null> {
  const { root, store, run } = loadRun(io, slug, USAGE)
  if (openAttempt(readRun(store, run.id)) < 0) return null
  const release = takeRepositoryTask(store, root, run.id)
  if (!release) return null
  try {
    return await settleRun(slug, io, grant)
  } finally {
    release()
  }
}

// A dead controller loses its worker handles. Durable turns have already been charged.
async function settleReview(
  root: string,
  store: string,
  io: Io,
  opened: Of<'headless.turn-started'>,
  review: string,
  record: (event: Parameters<typeof appendEvent>[3]) => void,
) {
  const { reserved } = opened
  const ended = (angle: string, turn: Parameters<typeof turnOfAngle>[2]) =>
    record({
      type: 'headless.turn',
      turn: {
        ...turnOfAngle(
          review,
          angle,
          turn,
          reserved.tokens,
          opened.step === 'plan' ? 'plan' : 'build',
        ),
        interrupted: true,
      },
    })
  const readings = review.startsWith('qa-') ? readQa(store, root) : []
  const kept = readings.find((entry) => entry.id === review)
  if (kept) {
    const choice = { client: kept.client, model: kept.model }
    await recoverQa({
      root,
      store,
      env: io.env,
      record: kept,
      choice,
      save: () => saveQa(store, root, readings, kept),
      budget: { mayStart: () => ({ limit: 0 }), ended },
    })
  } else {
    const record = findReview(store, root, review)
    if (record) await settleAngles({ root, store, io, ended }, record)
  }
}

/** Settle a run whose controller is gone, for a caller that already holds the run. */
export async function settleRun(slug: string, io: Io, grant: Policy): Promise<Stop | null> {
  const context = loadRun(io, slug, USAGE)
  const { root, store, run } = context
  closePartialEvent(store, run.id)
  const events = readRun(store, run.id)
  const start = openAttempt(events)
  const attempt = events.slice(start)
  if (start < 0 || attempt.at(-1)?.type === 'headless.interrupted') return null
  const record = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(store, run.id, root, event)
  // The angles of a review end one by one, and only its result says that all of them did.
  const before = latest(
    attempt.filter((event) => event.type !== 'headless.turn' || !event.turn.angle),
    'headless.turn',
  )
  const last = latest(
    before ? attempt.slice(attempt.indexOf(before)) : attempt,
    'headless.turn-started',
  )
  const opened =
    last?.angles &&
    attempt.some(
      (event) =>
        (event.type === 'headless.reviewed' && event.review === last.review) ||
        ((event.type === 'build.reviewed' || event.type === 'plan.reviewed') &&
          event.result.review === last.review),
    )
      ? undefined
      : last
  // A recovery that was itself interrupted had already measured the turn.
  const measured = before?.turn.interrupted ? before.turn : undefined
  const step = opened?.step ?? measured?.step
  const review = opened?.review ?? measured?.review
  const reserves = opened?.reserves ?? measured?.reserves
  const name = reserves ? 'reserved checks' : review ? 'review' : step
  const at = opened?.at ?? measured?.at ?? attempt[0]?.at ?? new Date().toISOString()
  // What the person ended says nothing of the work, so it does not count as one without progress.
  const byPerson = attempt.slice(opened ? attempt.indexOf(opened) : 0).some(isEnded)
  const found: string[] = byPerson ? ['You ended it with wl factory stop --now.'] : []
  const done: string[] = []
  let parked: Stop | null = null
  try {
    let client: Awaited<ReturnType<typeof stopGroup>> = 'gone'
    if (opened?.angles && opened.review) {
      await settleReview(root, store, io, opened, opened.review, record)
      found.push('The review from several angles had no recorded end.')
      done.push('Kept the answers it already had.')
    } else if (opened) {
      const leader = latest(attempt.slice(attempt.indexOf(opened)), 'headless.client')
      client = leader ? await stopGroup({ pid: leader.pid, process: leader.process }) : false
      // The next wl ends what goes on at once, and that can be before this run is looked at.
      const before = takeEnded(store, run.id).find(({ pid }) => pid === leader?.pid)?.ended
      if (client === 'gone' && before) client = 'stopped'
      // A container goes on without the program that started it, also after a restart.
      const left = await endLeftovers(root, store, run.id, io.env).catch((error: unknown) => error)
      record({
        type: 'headless.turn',
        turn: measureTurn(
          ...([context, io, opened] as const),
          client === 'gone' ? undefined : before ? Date.parse(before) : Date.now(),
        ),
      })
      found.push(`The ${name} turn had no recorded end.`)
      if (left) throw left
      const worker = usesModel(opened) ? 'client' : 'wl pr command'
      if (!client)
        park(
          leader
            ? `The ${worker} of the interrupted ${name} turn may still be running (process ${leader.pid}).`
            : `Nothing shows whether the interrupted ${name} turn had started its ${worker}.`,
          `make sure that it has ended, then continue with wl run ${slug}.`,
        )
      if (client === 'stopped') done.push(`Stopped its ${worker}, process ${leader?.pid}.`)
    }
    const current = loadRun(io, slug, USAGE)
    // The client may have approved its spec before it ended, so the step decides and not the record.
    const plan = step ? step === 'plan' : !current.run.specHash
    done.push(...restoreWorkFiles(current, planFolder(root, current.run), plan))
    done.push(...restoreWorkFiles(current, current.work, false))
    done.push(...settleCut(current))
    // First, because the commands that record a result only check the policy inside a turn.
    inspectChanges(current, io, grant, plan)
    done.push(...(await adoptCommit(current, io, grant)))
    done.push(...(await adoptPullRequest(loadRun(io, slug, USAGE), io)))
    const now = readRun(store, run.id)
    const previous =
      step &&
      !byPerson &&
      latest(
        now.filter(
          (event) =>
            event.type !== 'headless.interrupted' ||
            (event.interruption.step === step &&
              !event.interruption.person &&
              Boolean(event.interruption.review) === Boolean(review) &&
              Boolean(event.interruption.reserves) === Boolean(reserves)),
        ),
        'headless.interrupted',
      )
    if (
      step &&
      previous &&
      !now.slice(now.indexOf(previous)).some(
        (event) =>
          (reserves ? WRITTEN : review ? REVIEWED : DELIVERED[step]).includes(event.type) ||
          // Each angle that answered is one that nobody has to ask again.
          (event.type === 'headless.turn' && event.turn.angle && !event.turn.message),
      )
    )
      park(
        `The ${reserves ? 'writing of the reserved checks' : review ? 'review' : `${step} step`} was interrupted twice without progress, at ${previous.interruption.at} and ${at}.`,
        `look for what ended the process, then continue with wl run ${slug}.`,
      )
  } catch (error) {
    if (!(error instanceof CliError) || error instanceof Unreachable) throw error
    found.push(error.message)
    const now = (io.clock ?? systemClock).now()
    parked = untilSolved(
      {
        reason: 'refused',
        message: error.message,
        next: error.next ?? `continue with wl run ${slug}.`,
        ...(step ? { step } : {}),
        ...(review ? { review: true as const } : {}),
        ...(error instanceof AgentEnvironmentError
          ? { project: environmentProblem(agentEnvironment(root, io.env)) }
          : {}),
      },
      { slug, events, now },
    )
  }
  record({
    type: 'headless.interrupted',
    interruption: {
      at,
      ...(step ? { step } : {}),
      ...(review ? { review } : {}),
      ...(reserves ? { reserves } : {}),
      ...(byPerson ? { person: true as const } : {}),
    },
    found,
    done,
  })
  if (parked) record({ type: 'headless.stopped', stop: parked })
  return parked
}
