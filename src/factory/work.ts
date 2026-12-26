// Take one queue item, or carry a recorded run on, and record why it stopped. A single pass and a
// watch share this, so both leave the same evidence behind.
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadRun } from '../build/context.js'
import { readConfig, worktreesOn } from '../check/config.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { type GoalStop, goalWork, startGoalAttempt } from '../goal/intake.js'
import { hostFor } from '../hosts/index.js'
import type { Binding } from '../integrations/bindings.js'
import { followedBy, sentBackBy } from '../learn/next-task.js'
import { maintenanceWork } from '../maintenance/intake.js'
import { writtenType } from '../maintenance/items.js'
import { startProposal, trackerId } from '../maintenance/start.js'
import { startPlan } from '../plan/command.js'
import { isWorkType, slugProblem, taskSlug } from '../plan/naming.js'
import { agreedLines } from '../plan/proposal.js'
import { specPath } from '../plan/workspace.js'
import { ask, type Policy } from '../policy/policy.js'
import { reservesHere, sameModelStop } from '../policy/reserved.js'
import {
  anglePlan,
  buildersOf,
  currentChoices,
  fallbackClient,
  neededChoices,
  requireClients,
  reserveChoices,
  reserveNeeds,
  reviewModeOf,
  reviewsOn,
  withAngles,
} from '../run/clients.js'
import { drive, endpoint, modelSteps } from '../run/command.js'
import { escalationOn } from '../run/escalation.js'
import { AnswerRefused, RunBusy } from '../run/reply.js'
import { openPlanWorktree } from '../run/workspace.js'
import { signalWork } from '../signals/grant.js'
import { signalPreference, sourceNamed } from '../signals/sources.js'
import { startSignal } from '../signals/start.js'
import type { RunState } from '../state/project.js'
import { findRun } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { type Chosen, sliceNamed } from './choose.js'
import { onTracker } from './claims.js'
import { integrateRun } from './integration.js'
import { moveCards } from './move.js'
import { commentOnTask, type Task } from './queue.js'
import { factoryPreference } from './settings.js'
import { taskNow } from './task-now.js'

export interface Candidate extends Partial<Omit<Chosen, 'item'>> {
  item: Task
  /** The routine that proposed it. Its text then stays a proposal until the run starts. */
  routine?: string
  /** The source whose failure it corrects, and whether it goes before the queue. */
  signal?: { source: string; first: boolean }
  /** The goal that it is an attempt of, and whether it goes before the queue. */
  goal?: { slug: string; first: boolean }
}

/** What the watch calls work that is no item of the queue. */
export const ownWork = ({ routine, signal, goal }: Candidate) =>
  routine
    ? `Maintenance ${routine}`
    : signal
      ? `Signal of ${signal.source}`
      : goal
        ? `Goal ${goal.slug}`
        : undefined
/** Whether it waits until the items of the queue have their place. */
export const goesLast = ({ routine, signal, goal }: Candidate) =>
  Boolean(routine || (signal && !signal.first) || (goal && !goal.first))
/** Corrections and goals, those that go before the queue first. */
export const inPlace = (own: readonly Candidate[]): Candidate[] => [
  ...own.filter((entry) => !goesLast(entry)),
  ...own.filter(goesLast),
]
export interface Share {
  tokens: number
  seconds: number
}
export interface Factory {
  root: string
  store: string
  io: Io
  usage: string
  options: { client?: string; model?: string }
  notes: string[]
  /** The policy and bindings in force now. Throws once intake has to close. */
  authorized(): { current: Policy; comment?: Binding }
}

type Clients = Pick<Factory, 'root' | 'store' | 'io' | 'options' | 'usage'>

/** The reviewers of new work, when it is reviewed from several angles. */
const angles = ({ root, store, io, options }: Omit<Clients, 'usage'>) =>
  reviewModeOf(root, store) === 'angles' ? anglePlan(root, store, io.env, { given: options }) : null

/** The turns that write the checks which a builder does not see, when some work can get them. */
const reserving = (
  { root, store, io, options }: Omit<Clients, 'usage'>,
  grant: Pick<Policy, 'until' | 'reserved'>,
) =>
  grant.until !== 'planned' && reservesHere(root, store, grant)
    ? reserveNeeds(reserveChoices(root, store, io.env, options))
    : []

/** The clients that new work can come to use, each one once. */
export const factoryClients = (
  { root, store, io, options }: Omit<Clients, 'usage'>,
  grant: Pick<Policy, 'until' | 'reserved'>,
): string[] => {
  const needed = [
    ...withAngles(
      neededChoices(
        modelSteps(null, grant.until, reviewsOn(root, store)),
        currentChoices(root, store, io.env, options),
        { escalate: escalationOn(root, store) },
      ),
      angles({ root, store, io, options }),
    ),
    ...reserving({ root, store, io, options }, grant),
  ]
  return [...new Set(needed.flatMap(({ choice }) => choice.client ?? []))]
}

/** New work starts only when every client it will need is there. */
function requireNewClients({ root, store, io, options, usage }: Clients, grant: Policy) {
  const choices = currentChoices(root, store, io.env, options)
  const steps = modelSteps(null, grant.until, reviewsOn(root, store))
  const needed = withAngles(
    neededChoices(steps, choices, { escalate: escalationOn(root, store) }),
    angles({ root, store, io, options }),
  )
  requireClients(
    [...needed, ...reserving({ root, store, io, options }, grant)],
    io.env,
    usage,
    root,
  )
}

/**
 * A client someone chose has to be there before intake starts. The default one may be missing
 * where nothing needs it, such as an empty queue, so each item checks it before it is claimed.
 */
export function requireChosenClients({ root, store, io, options, usage }: Clients, grant: Policy) {
  const choices = currentChoices(root, store, io.env, options)
  // A model named in the command can be the one that writes the checks, and each task would stop for it.
  const same = grant.reserved
    ? sameModelStop(
        reserveChoices(root, store, io.env, options).writer,
        buildersOf(choices, grant.reserved.for),
      )
    : null
  if (same) throw new CliError(same.message, EXIT.refused, same.next)
  const { from } = fallbackClient(io.env)
  const steps = modelSteps(null, grant.until, reviewsOn(root, store))
  const needed = withAngles(
    neededChoices(steps, choices, { escalate: escalationOn(root, store) }),
    angles({ root, store, io, options }),
  )
  requireClients(
    [...needed, ...reserving({ root, store, io, options }, grant)].filter(
      ({ choice }) => choice.clientFrom !== from,
    ),
    io.env,
    usage,
    root,
  )
}

export function requireIntake(root: string, io: Io, grant: Policy) {
  if (grant.until === 'integrated' && !hostFor(root, io.env).integration)
    ask('Factory integration needs GitHub for now.')
  if (!worktreesOn(readConfig(root))) ask('The factory needs worktrees enabled in this repository.')
}

export function cause(error: unknown) {
  return error instanceof CliError ? error.message : 'A repository command failed.'
}

export function workFrom(
  item: Task,
  grant: Policy,
  root: string,
  store: string,
  requeued: boolean,
  type?: string,
) {
  const kind =
    writtenType(item.body) ?? type ?? (grant.kinds.length === 1 ? grant.kinds[0] : undefined)
  if (!kind || !isWorkType(kind) || !grant.kinds.includes(kind))
    return ask(`Item ${item.id} needs one work type covered by the policy.`)
  const { initiative, slice } = sliceNamed(item.body)
  if (Boolean(initiative) !== Boolean(slice) || (slice && slugProblem(slice)))
    return ask(`Item ${item.id} needs both a valid initiative and slice or neither.`)
  const slug =
    (!requeued ? slice : undefined) ??
    taskSlug(
      slice ?? item.title,
      item.id,
      (name) => Boolean(findRun(store, root, name)) || existsSync(dirname(specPath(root, name))),
    )
  return { kind, slug, initiative, slice }
}

function trackStop({ root, store }: Factory, slug: string, error: unknown) {
  const run = findRun(store, root, slug)
  if (!run?.tracker) return
  appendEvent(store, run.id, root, {
    type: 'factory.stopped',
    stop: {
      reason: 'refused',
      message: cause(error),
      next: error instanceof CliError ? error.next : 'Inspect the recorded work.',
    },
  })
}

/** Leave the run's single comment on its tracker item, when the policy allows one. */
export async function finishComment({ root, store, io, authorized }: Factory, slug: string) {
  const run = findRun(store, root, slug)
  // A proposal is not an item of the tracker, so there is nothing to comment on.
  if (!run || !onTracker(run) || run.trackerComment) return
  // It has one comment, and the end of a day is not where the work ended.
  if (run.headless?.stop?.resumes && !run.factoryStop) return
  // What was agreed goes in that comment, so it waits until something is.
  if (run.criteria && !run.specHash) return
  const { current, comment } = authorized()
  if (!current.comment || !comment) return
  const next = run.factoryStop?.next ?? run.headless?.stop?.next ?? 'Review the recorded run.'
  // An interrupted tracker call may have succeeded. Reserve the attempt before sending it.
  appendEvent(store, run.id, root, { type: 'factory.commented', state: 'attempted' })
  const sent = await commentOnTask(
    root,
    io.env,
    comment.source,
    run.tracker,
    [
      `${run.slug}: ${endpoint(run)}.`,
      ...(run.pr ? [`Pull request: ${run.pr.url}`] : []),
      `Next: ${next}`,
      ...(run.criteria ? ['', ...agreedLines(run.criteria)] : []),
    ].join('\n'),
  )
  appendEvent(store, run.id, root, {
    type: 'factory.commented',
    state: sent ? 'sent' : 'unconfirmed',
  })
}

/** Whether an unused answer explains the failure, so the run keeps the stop it was asked at. */
function keepsStop({ root, store, notes }: Factory, slug: string, answer: string, error: unknown) {
  if (error instanceof RunBusy) {
    // The person may be driving the run by hand. The answer waits until that turn ends.
    notes.push(`${slug}: ${error.message}`)
    return true
  }
  const run = findRun(store, root, slug)
  if (!run || !(error instanceof AnswerRefused)) return false
  appendEvent(store, run.id, root, {
    type: 'factory.answer-refused',
    answer,
    message: error.message,
  })
  return true
}

export async function advance(
  factory: Factory,
  slug: string,
  { share, answer }: { share?: Share; answer?: string } = {},
) {
  const { root, store, io, options, notes, authorized } = factory
  try {
    const current = authorized().current
    const run = findRun(store, root, slug)
    // An answer belongs to the session that asked, whatever client the factory uses for new work.
    // The next item starts from the integration branch. If it did not have this one yet, both would
    // leave the same commit and only one of them could advance the branch.
    const waits = current.until === 'integrated'
    if (!run?.integrated)
      await drive(slug, io, answer ? { answer, share, waits } : { ...options, share, waits })
    const checked = findRun(store, root, slug)
    if (
      current.until === 'integrated' &&
      checked?.ready &&
      !checked.integrated &&
      !checked.maintenance
    ) {
      // Out of the queue is not known to be closed, and a person still merges the branch.
      const task = await taskNow({ root, store, env: io.env }, checked, current)
      if (task.is === 'changed')
        appendEvent(store, checked.id, root, {
          type: 'factory.stopped',
          stop: {
            ...{ reason: 'person', step: 'pull request', task: task.task, next: task.next },
            message: `${task.message} It is not in ${current.integration}.`,
          },
        })
      else if (task.is === 'unread') notes.push(`${slug}: ${task.note} The next pass tries again.`)
      else integrateRun(io, slug, current)
    }
  } catch (error) {
    if (answer && keepsStop(factory, slug, answer, error)) return
    trackStop(factory, slug, error)
  }
  try {
    await finishComment(factory, slug)
  } catch (error) {
    notes.push(`${slug}: ${cause(error)}`)
  }
  await moveCards(factory, slug)
}

export async function take(
  factory: Factory,
  candidate: Candidate,
  current: Policy,
  share: Share,
  started?: (slug: string) => void,
) {
  const { root, store, io, usage, notes } = factory
  const { item, earlier, routine, signal, goal, why, type, merged, proposes } = candidate
  let slug: string | undefined
  try {
    requireNewClients(factory, current)
    const quiet: Io = { ...io, unattended: true, out() {}, err() {} }
    if (routine || signal || goal) {
      const now = io.clock?.now()
      slug = goal
        ? await startGoalAttempt(factory, goal.slug, quiet, {
            policy: current,
            now: now ?? Date.now(),
          })
        : signal
          ? await startSignal(factory, sourceNamed(factory, signal.source), item.id, quiet, {
              policy: current,
              now: now ?? Date.now(),
            })
          : await startProposal(factory, { routine: routine ?? '', id: item.id }, quiet, {
              policy: current,
              now,
            })
      openPlanWorktree(loadRun(io, slug, usage))
      started?.(slug)
      await moveCards(factory, slug)
      return await advance(factory, slug, { share })
    }
    const work = workFrom(item, current, root, store, Boolean(earlier), type)
    slug = work.slug
    // Anybody can write this line, so it only links to a change that was sent back here.
    const named = followedBy(item.body)
    const sent = named && !earlier && !work.initiative ? findRun(store, root, named) : null
    const followed = sent && sentBackBy(sent) ? sent.slug : null
    await startPlan(
      [
        '--type',
        work.kind,
        ...(work.initiative ? ['--in', work.initiative] : []),
        ...(followed ? ['--after', followed] : []),
        '--',
        slug,
        item.title,
      ],
      quiet,
      {
        tracker: item,
        ...(why ? { chosen: why } : {}),
        ...(proposes ? { proposes } : {}),
        ...(merged?.length ? { merged } : {}),
        integrationBase: current.integration ?? undefined,
        ...(earlier ? { requeuedFrom: { run: earlier.id, slug: earlier.slug } } : {}),
        ...(work.slice && work.slice !== slug ? { sliceSlug: work.slice } : {}),
      },
    )
    openPlanWorktree(loadRun(io, slug, usage))
    started?.(slug)
    await moveCards(factory, slug)
    await advance(factory, slug, { share })
  } catch (error) {
    const own = ownWork(candidate)
    const id = routine ? trackerId(routine, item.id) : item.id
    const run = slug ? findRun(store, root, slug) : null
    if (
      slug &&
      (run?.tracker?.id === id ||
        (signal && run?.signal?.item === id) ||
        (goal && run?.goalOf?.slug === goal.slug))
    ) {
      trackStop(factory, slug, error)
      await moveCards(factory, slug)
    } else notes.push(`${own ? `${own}: ${item.id}` : `Item ${id}`}: ${cause(error)}`)
  }
}

/** Proposals as candidates, after everything that came from the queue. */
export const proposalsFor = async (
  { root, store, io, notes }: Pick<Factory, 'root' | 'store' | 'io' | 'notes'>,
  grant: Policy,
  now: number,
): Promise<Candidate[]> =>
  (await maintenanceWork({ root, store }, grant, io.env, now, notes)).map(({ routine, item }) => ({
    routine,
    item: { id: item.id, title: item.title, body: item.body, url: item.url ?? '' },
  }))

/** The corrections that the grant lets the factory start, in the place that the person gave them. */
export function signalsFor(
  { root, store, io }: Pick<Factory, 'root' | 'store' | 'io'>,
  grant: Policy,
  now: number,
): Candidate[] {
  const place = { root, store }
  const order = signalPreference(place, 'queue-signals')
  return signalWork(place, grant, io.env, now).map(({ source, id, title, urgent }) => ({
    signal: { source, first: order === 'before' || (order === 'urgent' && urgent) },
    item: { id, title, body: '', url: '' },
  }))
}

/** The next attempt at each granted goal, in the place that the person gave them, and why others stop. */
export async function goalsFor(
  { root, store, io, notes }: Pick<Factory, 'root' | 'store' | 'io' | 'notes'>,
  grant: Policy,
  now: number,
): Promise<{ work: Candidate[]; stops: GoalStop[] }> {
  const place = { root, store }
  const first = factoryPreference(root, store, 'queue-goals') === 'before'
  const { free, stops } = await goalWork(place, grant, io, now, notes)
  return {
    stops,
    work: free.map(({ goal, attempt, title }) => ({
      goal: { slug: goal, first },
      item: { id: `attempt ${attempt}`, title, body: '', url: '' },
    })),
  }
}

/** Reviewed work an integration policy can carry on without another word from the person. */
export const awaitsIntegration = (run: RunState, grant: Policy) =>
  run.integrationBase === grant.integration &&
  !run.integrated &&
  !['dropped', 'closed'].includes(run.phase) &&
  Boolean(
    run.ready ||
      (run.pr &&
        run.review &&
        !run.review.findings.length &&
        run.review.tree === run.committedTree),
  )

/** What a run used since a moment, for the share of the day it may still be using. */
export function spentSince(store: string, run: RunState | null, since: number): Share {
  const spent = { tokens: 0, seconds: 0 }
  for (const event of run ? readRun(store, run.id) : [])
    if (event.type === 'headless.turn' && Date.parse(event.turn.at) >= since) {
      spent.tokens += event.turn.tokens ?? 0
      spent.seconds += event.turn.seconds
    }
  return spent
}
