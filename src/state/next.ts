// wl next: the one thing to do next in this repository, and the command for it (#139). Every run's
// phase and every approved initiative's slices are recorded, so the answer is read, not guessed.

import { requireRoot } from '../check/command.js'
import { chainOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { detectSession } from '../cli/session.js'
import { defaultSkillInvoker, type SkillInvoker, setupPrompt, skillInvoker } from '../cli/skill.js'
import { attemptsOf } from '../goal/attempts.js'
import { patienceOf } from '../goal/settings.js'
import { type GoalSummary, standingText, summaryOf } from '../goal/standing.js'
import { hostFor } from '../hosts/index.js'
import { englishList } from '../install/client.js'
import { addCheckpointProgress, checkpointStanding } from '../learn/checkpoints.js'
import { decisionDue, successIn } from '../learn/decision-due.js'
import { planAfter } from '../learn/follow-up.js'
import {
  initiativeComplete,
  lastRolloutSlice,
  ownerOf,
  sliceRuns,
  waitingFor,
} from '../plan/initiative.js'
import { conflictingRuns } from '../pr/conflicts.js'
import { rolloutLine } from '../rollout/state.js'
import { blockers } from '../setup/look.js'
import type { ClientSession } from './events.js'
import type { GoalState } from './goals.js'
import { storeRoot } from './location.js'
import type { RunState } from './project.js'
import { listRuns } from './runs.js'
import { REHEARSAL_GAPS } from './status.js'
import { viewHint } from './view-hint.js'

const USAGE = 'wl next [--json]'

/**
 * What follows a slice's release or decision: wl next knows whether its learn step or the next
 * slice is due, and with chain on the agent follows it in the same turn (#140).
 */
export const followNext = (chain: boolean) =>
  chain ? 'Next: wl next, and follow it now.' : 'Next: wl next'

export type NextKind =
  | 'discover'
  | 'frame'
  | 'plan'
  | 'build'
  | 'pr'
  | 'release'
  | 'learn'
  | 'slice'
  | 'idea'

export interface NextAction {
  kind: NextKind
  /** The run or slice the action is about; null when there is nothing in progress. */
  slug: string | null
  text: string
  command: string
  skill?: string
  args?: string
  /**
   * Whether it needs nothing from the person until its own decision point, so with chain on the
   * agent follows it in the same turn (#154).
   */
  ready: boolean
  /** The initiative a slice belongs to, so its ready siblings are listed with it (#159). */
  initiative?: string
  /** The scope it releases, measures or decides, which goes on whatever the others do. */
  scoped?: string
  /** Set when the run's latest step ran in another recognised session (#168). */
  otherSession?: true
}

export interface Next {
  action: NextAction
  /**
   * Other slices ready at the same time, which can each run in a session of their own (#159), after
   * what the scopes of an initiative are waiting for (#450).
   * Listed with their commands, since the person starts them.
   */
  also: NextAction[]
  /** Actions whose latest step ran in another recognised session, in the same order (#175). */
  elsewhere: NextAction[]
  /** Other actions at the same level, which wl status lists. */
  more: number
  /** What those other actions are, for the line that counts them. */
  label: string
}

/**
 * Whether the run's latest step ran in a recognised session other than this one. Only both known
 * sessions can tell: from a terminal, a stale build and one still running look the same.
 */
const heldElsewhere = (run: RunState, current: ClientSession | null) =>
  current !== null &&
  run.lastSession !== null &&
  (run.lastSession.client !== current.client || run.lastSession.id !== current.id)

/** A refused rehearsal, in every session's next step, so the person hears of it (#257, #269). */
const unrehearsedStep = (run: RunState) =>
  run.unrehearsed
    ? `its Success checks were not rehearsed, because ${REHEARSAL_GAPS[run.unrehearsed]}, so tell the person to check them on the preview; `
    : ''

/** What a run in progress says when another session is working on it: the person decides. */
const IN_ANOTHER: Partial<Record<RunState['phase'], (run: RunState, change: string) => string>> = {
  researching: ({ slug }) => `${slug} is being researched in another session.`,
  framing: ({ slug }) => `${slug} is being framed in another session.`,
  planning: ({ slug }) => `${slug} is being planned in another session.`,
  approved: ({ slug }) => `${slug} was approved in another session and is ready to build.`,
  building: ({ slug }) => `${slug} is being built in another session.`,
  blocked: ({ slug }) =>
    `${slug} reached its attempt limit in another session: the person decides how to go on.`,
  committed: ({ slug }, change) =>
    `${slug} was committed in another session and needs its ${change}.`,
  'in review': (run, change) =>
    `${run.slug} is in review in another session at ${run.pr?.url ?? `its ${change}`}: ${unrehearsedStep(run)}once the person merges it, record the merge.`,
  released: ({ slug }) => `${slug} is waiting for its decision in another session.`,
}

/**
 * Work another session holds keeps its command, so the person can still continue it here, but
 * is never followed by itself:
 * two agents would edit one worktree and record attempts on one run (#168).
 */
function forSession(
  run: RunState,
  current: ClientSession | null,
  action: NextAction,
  change: string,
): NextAction {
  // What an initiative waits for after its approval can come days later, and holds no checkout. The
  // sessions of its slices do, and each slice has a run of its own.
  const free = run.kind === 'initiative' && run.phase !== 'planning'
  const other = free ? undefined : IN_ANOTHER[run.phase]
  if (!other || !heldElsewhere(run, current)) return action
  return { ...action, text: other(run, change), ready: false, otherSession: true }
}

function unfinished(run: RunState, invoke: SkillInvoker, change: string): NextAction | null {
  const slug = run.slug
  if (run.ended) return null
  switch (run.phase) {
    // Research ends when its brief is written and checked; the budget says when to stop (#254).
    case 'researching':
      return {
        kind: 'discover',
        slug,
        text: `${slug} is being researched: write up its brief and finish it.`,
        command: `wl discover finish ${slug}`,
        ready: false,
      }
    // A frame waits for the person's decision; one decided go waits for its plan (#242). A problem
    // on hold is not in progress: it waits for the person, and wl status shows it.
    case 'framing':
      return {
        kind: 'frame',
        slug,
        text: `${slug} is being framed: finish its problem and ask the person to decide.`,
        command: `wl frame decide ${slug} go|hold|drop --note "<why>"`,
        ready: false,
      }
    case 'go':
      return {
        kind: 'plan',
        slug,
        text: `${slug} was decided go and has no plan yet.`,
        ...invoke('wl-plan', `--from ${slug} <idea>`),
        // The person already decided to go ahead; planning needs nothing more until approval (#292).
        ready: true,
      }
    case 'planning':
      return {
        kind: 'plan',
        slug,
        text: `${slug} is being planned: finish its ${run.kind === 'initiative' ? 'initiative' : 'spec'} and ask the person to approve it.`,
        command: `wl plan approve ${slug}`,
        ready: false,
      }
    case 'approved':
      return run.kind === 'initiative'
        ? null
        : {
            kind: 'build',
            slug,
            text: `${slug} is approved and ready to build.`,
            ...invoke('wl-build', slug),
            ready: true,
          }
    case 'building':
      return {
        kind: 'build',
        slug,
        text: `${slug} is being built.`,
        ...invoke('wl-build', slug),
        ready: true,
      }
    case 'blocked':
      return {
        kind: 'build',
        slug,
        text: `${slug} reached its attempt limit: the person decides how to go on.`,
        ...invoke('wl-build', slug),
        ready: false,
      }
    case 'committed':
      return {
        kind: 'pr',
        slug,
        text: run.pr
          ? `${slug} has a follow-up commit for its ${change}.`
          : `${slug} is committed and needs its ${change}.`,
        command: `wl pr ${slug}`,
        ready: true,
      }
    default:
      return null
  }
}

const oldest = (a: RunState, b: RunState) => a.updatedAt.localeCompare(b.updatedAt)

/** Where a goal is, and whether an attempt for it is still going on. */
export interface GoalNow {
  summary: GoalSummary
  busy: boolean
}

/** A goal that the person has not agreed, or one that is still far. One that is over needs nothing. */
function goalActions(
  goals: readonly GoalNow[],
  state: 'proposed' | 'open',
  invoke: SkillInvoker,
): NextAction[] {
  return goals.flatMap(({ summary, busy }): NextAction[] => {
    // What an attempt needs is its own action.
    if (summary.state !== state || busy) return []
    return [
      {
        // The published kinds are closed, and what moves a goal is a plan.
        kind: 'plan',
        slug: summary.slug,
        text:
          state === 'open'
            ? `Goal ${summary.slug}: ${standingText(summary)}`
            : `The goal ${summary.slug} is not agreed yet: finish its measure and limits, and ask the person to agree it.`,
        ...invoke('wl-goal', summary.slug),
        ready: false,
      },
    ]
  })
}

const SLICES = 'slices ready'

/** Every action that a repository offers, under what it waits for, the first level first. */
function actionLevels(
  runs: readonly RunState[],
  hasSuccess: (run: RunState) => boolean,
  current: ClientSession | null,
  invoke: SkillInvoker,
  conflicting: (run: RunState) => boolean,
  change: string,
  goals: readonly GoalNow[] = [],
): { label: string; actions: NextAction[] }[] {
  const forRun = (run: RunState, current: ClientSession | null, action: NextAction) =>
    forSession(run, current, action, change)
  const scoped = (run: RunState) => {
    const scope = run.scopeOf ? run : ownerOf(run, runs)
    return scope?.scopeOf ? { scoped: scope.slug } : {}
  }
  // A slug planned again leaves its earlier runs behind; like every command that takes a slug,
  // only the most recent one counts (#149).
  const latest = new Map<string, RunState>()
  for (const run of runs) {
    const known = latest.get(run.slug)
    if (!known || known.updatedAt < run.updatedAt) latest.set(run.slug, run)
  }
  // A problem decided go leaves the list once a plan starts from it (#244).
  const planned = new Set(runs.flatMap((run) => (run.from ? [run.from.run] : [])))
  const sorted = [...latest.values()]
    .filter((run) => !(run.kind === 'problem' && planned.has(run.id)))
    .sort(oldest)
  return [
    {
      label: 'in progress',
      actions: [
        ...sorted.flatMap((run) => {
          const action = unfinished(run, invoke, change)
          return action ? [forRun(run, current, action)] : []
        }),
        ...goalActions(goals, 'proposed', invoke),
      ],
    },
    {
      label: 'in review',
      actions: sorted
        .filter((run) => run.phase === 'in review')
        .map((run) =>
          forRun(
            run,
            current,
            // A pull request that conflicts with its base cannot be merged until the base is in.
            !run.policyMerge?.commit && conflicting(run)
              ? {
                  kind: 'build',
                  slug: run.slug,
                  text: `${run.slug}'s ${change} conflicts with its base: merge the base into the build.`,
                  command: `wl build start ${run.slug} --update`,
                  ready: true,
                }
              : {
                  kind: 'release',
                  slug: run.slug,
                  text: run.policyMerge?.commit
                    ? `${run.slug} was merged by the policy at ${run.pr?.url}: ${unrehearsedStep(run)}record the merge.`
                    : `${run.slug} is in review at ${run.pr?.url ?? `its ${change}`}: ${unrehearsedStep(run)}once the person merges it, record the merge.`,
                  command: `wl release ${run.slug}`,
                  ready: false,
                },
          ),
        ),
    },
    {
      label: 'not measured yet',
      actions: sorted
        .filter(({ outside, phase }) => outside?.purpose && !outside.hash && phase === 'released')
        .map((run) =>
          forRun(run, current, {
            kind: 'learn',
            slug: run.slug,
            text: `${run.slug} has no agreed checks yet: write its outcome with the person.`,
            ...invoke(run.outside?.rollout ? 'wl-rollout' : 'wl-learn', run.slug),
            ready: false,
          }),
        ),
    },
    {
      label: 'ready to learn',
      actions: sorted
        .filter(
          (run) =>
            run.phase === 'released' && (run.deploymentPending || lastRolloutSlice(run, runs)),
        )
        .map((run) =>
          forRun(run, current, {
            kind: 'learn',
            slug: run.slug,
            text: run.deploymentPending
              ? `${run.slug} is released. Learn waits for its deployment.`
              : `${run.slug} is the last slice${ownerOf(run, runs)?.scopeOf ? ` of ${ownerOf(run, runs)?.slug}` : ''}. Learn records it as done so the ${ownerOf(run, runs)?.scopeOf ? 'scope' : 'initiative'} can start rollout.`,
            ...invoke('wl-learn', run.slug),
            ready: true,
            ...scoped(run),
          }),
        ),
    },
    {
      label: 'waiting for rollout',
      actions: sorted
        .filter(
          (run) =>
            run.rollout &&
            run.rollout.due !== 'complete' &&
            (run.phase === 'released' ||
              (run.kind === 'initiative' && initiativeComplete(run, runs))),
        )
        .map((run) =>
          forRun(run, current, {
            kind: 'release',
            slug: run.slug,
            text: `${run.slug} rollout: ${rolloutLine(run)}.`,
            ...invoke('wl-rollout', run.slug),
            ready:
              run.kind === 'initiative' && run.rollout?.due === 'observe' && !run.rollout.drift,
            ...scoped(run),
          }),
        ),
    },
    {
      label: 'waiting for checkpoint',
      actions: sorted.flatMap((run): NextAction[] => {
        if (run.learned || !run.checkpoints?.next) return []
        return [
          forRun(run, current, {
            kind: 'learn',
            slug: run.slug,
            text: `${run.slug}: ${checkpointStanding(run.checkpoints)}`,
            ...invoke('wl-learn', run.slug),
            ready: run.checkpoints.next.ready,
            // One that is not due yet has nothing to offer beside other work.
            ...(run.checkpoints.next.ready ? scoped(run) : {}),
          }),
        ]
      }),
    },
    {
      label: 'follow-up ready',
      actions: sorted.flatMap((run): NextAction[] => {
        const decision = run.learned?.decision
        if (
          (decision !== 'iterate' && decision !== 'remove') ||
          // Its task is in the tracker, and the queue takes it from there.
          run.nextTask?.url ||
          sorted.some((other) => other.after?.run === run.id && other.phase !== 'dropped')
        )
          return []
        return [
          forRun(run, current, {
            kind: 'plan',
            slug: run.slug,
            text: `${run.learned?.policy ? 'The policy' : 'The person'} chose to ${decision} ${run.slug}. Its recorded evidence is ready for the next plan.`,
            ...planAfter(run, decision, invoke),
            ready: true,
          }),
        ]
      }),
    },
    {
      label: 'waiting for a decision',
      actions: sorted
        .filter((run) => decisionDue(run, runs, hasSuccess))
        .map((run) =>
          forRun(run, current, {
            kind: 'learn',
            slug: run.slug,
            text:
              run.kind === 'initiative'
                ? `${run.slug} is released, and waits for the person's decision.`
                : `${run.slug} is released, and its Success checks are waiting for the person's decision.`,
            ...invoke('wl-learn', run.slug),
            ready: false,
            ...scoped(run),
          }),
        ),
    },
    {
      label: SLICES,
      actions: sorted.flatMap((run) => {
        // The initiative lists the slices of all its scopes, in the order of the PRD.
        if (
          run.kind !== 'initiative' ||
          run.scopeOf ||
          run.phase === 'dropped' ||
          run.ended ||
          !run.slices
        )
          return []
        const slices = sliceRuns(run, runs)
        // A slice is ready once every slice it needs is merged (#159): by default the one before it.
        return slices.flatMap((item, index) => {
          if (item.run || waitingFor(run, slices, index).length) return []
          const { slug, type, delivers, scope } = item.slice
          return [
            {
              kind: 'slice' as const,
              slug,
              text: `Slice ${index + 1} of ${slices.length} of ${run.slug}${scope ? `, in ${scope},` : ''} is next: ${delivers.replace(/[.!?]*$/, '')}.`,
              ...invoke('wl-plan', `--in ${run.slug} ${slug} (${type}): ${delivers}`),
              ready: true,
              initiative: run.slug,
            },
          ]
        })
      }),
    },
    { label: 'goals open', actions: goalActions(goals, 'open', invoke) },
  ]
}

/**
 * The first action of each piece of work of a repository, by its slug, for whoever shows them all.
 * Slices that nobody planned yet are under their initiative. No session holds any of them, because
 * what is shown outlives the one that asked.
 */
export function actionsBySlug(
  runs: readonly RunState[],
  hasSuccess: (run: RunState) => boolean,
  invoke: SkillInvoker,
  change: string,
): Map<string, NextAction> {
  const first = new Map<string, NextAction>()
  for (const { actions } of actionLevels(runs, hasSuccess, null, invoke, () => false, change))
    for (const action of actions) {
      const owner = action.initiative ?? action.slug
      if (owner && !first.has(owner)) first.set(owner, action)
    }
  return first
}

/**
 * The next action, from the runs of one repository. `hasSuccess` says whether a run's approved
 * document has a Success section, which only the store can tell.
 */
export function nextAction(
  runs: readonly RunState[],
  hasSuccess: (run: RunState) => boolean,
  current: ClientSession | null = null,
  invoke: SkillInvoker = defaultSkillInvoker,
  conflicting: (run: RunState) => boolean = () => false,
  change = 'pull request',
  goals: readonly GoalNow[] = [],
): Next {
  const levels = actionLevels(runs, hasSuccess, current, invoke, conflicting, change, goals)
  const ready = levels.find(({ label }) => label === SLICES)?.actions ?? []
  const elsewhere = levels.flatMap((level) => level.actions.filter((action) => action.otherSession))
  for (const level of levels) {
    const [action, ...rest] = level.actions.filter((candidate) => !candidate.otherSession)
    if (!action) continue
    // Ready slices run in parallel, each in a session of its own, so they are listed whatever
    // comes first (#167); a slice first lists only its own initiative's, and counts the rest.
    const slices = action.initiative
      ? rest.filter((other) => other.initiative === action.initiative)
      : ready
    // A draft of one scope must not hide that another one waits for its rollout or its decision.
    // Only the first step of each is listed, since its next one comes after it.
    const scopes = levels
      .flatMap((other) => other.actions)
      .filter((held) => held.scoped && !held.otherSession)
      .filter((held, index, all) => all.findIndex(({ scoped }) => scoped === held.scoped) === index)
      .filter((held) => held.scoped !== action.scoped)
    const also = [...scopes, ...slices]
    const counted = rest.filter((other) => !also.includes(other))
    return { action, also, elsewhere, more: counted.length, label: level.label }
  }
  const [held] = elsewhere
  return {
    action: held ?? {
      kind: 'idea',
      slug: null,
      text: 'Nothing is in progress here.',
      ...invoke('wl-plan', '<idea>'),
      ready: false,
    },
    also: [],
    elsewhere,
    more: 0,
    label: '',
  }
}

/** Whether the agent follows the action in the same turn: only with chain on, and when ready. */
export const followNow = (next: Next, chain: boolean) => chain && next.action.ready

export function formatNext(next: Next, chain = false): string {
  const listed = next.elsewhere.filter((action) => action !== next.action)
  return [
    next.action.text,
    `  ${next.action.command}`,
    // Every ready slice with its command; the person starts the others in sessions of their own,
    // while "Follow it now." stays about the first, so a chained turn builds one slice only.
    ...next.also.flatMap((other) => [other.text, `  ${other.command}`]),
    ...(next.also.length ? ['Each can run in its own session.'] : []),
    ...(followNow(next, chain) ? ['Follow it now.'] : []),
    ...(next.more ? [`${next.more} more ${next.label}: wl status lists them.`] : []),
    ...(listed.length
      ? ['In other sessions:', ...listed.flatMap((other) => [other.text, `  ${other.command}`])]
      : []),
  ].join('\n')
}

/** The wholeloop/next@1 object: the first action without its internal fields. */
export function nextPayload(next: Next, chain: boolean) {
  const { ready: _ready, initiative: _initiative, scoped: _scoped, ...action } = next.action
  const listed = ({ slug, command, skill, args }: NextAction) => ({
    slug,
    command,
    ...(skill ? { skill, args } : {}),
  })
  return {
    ...action,
    more: next.more,
    followNow: followNow(next, chain),
    // Added only when there are some, so the object stays as it was for everything else.
    ...(next.also.length ? { also: next.also.map(listed) } : {}),
    ...(next.elsewhere.length ? { elsewhere: next.elsewhere.map(listed) } : {}),
  }
}

/** The next action here; askPrs asks gh which pull requests conflict with their base (#247). */
export function nextForRepository(
  store: string,
  root: string,
  env: NodeJS.ProcessEnv,
  askPrs = false,
): Next {
  const recorded: GoalState[] = []
  const runs = addCheckpointProgress(store, listRuns(store, { repo: root, goals: recorded }))
  const goals = recorded.map((goal) => {
    const attempts = attemptsOf(goal, runs)
    return {
      summary: summaryOf(goal, attempts, Date.now(), patienceOf(root)),
      busy: attempts.some(({ result }) => result === 'open'),
    }
  })
  const conflicting = askPrs ? conflictingRuns(root, env, runs) : new Set<string>()
  return nextAction(
    runs,
    successIn(store),
    detectSession(env),
    skillInvoker(env, root),
    (run) => conflicting.has(run.id),
    hostFor(root, env).change,
    goals,
  )
}

export const nextCommand: Command = {
  summary: 'Say what to do next in this repository, and the command for it',
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(args, { json: { type: 'boolean' } }, USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const next = nextForRepository(store, root, io.env, true)
    const chain = chainOn(root)
    if (values.json) printJson(io, 'wholeloop/next@1', nextPayload(next, chain))
    else {
      io.out(formatNext(next, chain))
      // An agent that goes on in this turn would not tell the person.
      const hint = followNow(next, chain)
        ? null
        : viewHint(store, io.env, skillInvoker(io.env, root))
      if (hint) io.out(hint)
      // With work under way it would only repeat what each step says when it needs it.
      // A session already has its client, and only a turn that wl starts needs it on the PATH.
      const missing = (next.action.kind === 'idea' ? blockers(root, io, true) : []).filter(
        ({ name }) => name !== 'Client' || !detectSession(io.env),
      )
      if (missing.length)
        io.out(
          `This repository is not ready yet: ${englishList(missing.map(({ name }) => name.toLowerCase()))}. ${setupPrompt(io.env, root)} says how to solve it.`,
        )
    }
    return EXIT.ok
  },
}
