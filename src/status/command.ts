// wl status: where every piece of work is. Its JSON form is the stable interface for skills,
// scripts and a future desktop app, so fields are only ever added (#17).

import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { skillInvoker } from '../agent/skill.js'
import { boardNotes } from '../board/standing.js'
import { personCheckLines } from '../confirm/evidence.js'
import { mergeLines } from '../factory/choose.js'
import { duration, escalationsOf, openRuns, watchLines } from '../factory/escalation.js'
import { policyNotices } from '../factory/tell.js'
import { attemptsOf } from '../goal/attempts.js'
import { patienceOf } from '../goal/settings.js'
import { type GoalSummary, standingText, summaryOf } from '../goal/standing.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress } from '../learn/checkpoints.js'
import { successIn } from '../learn/decision-due.js'
import { maintenanceStanding } from '../maintenance/routines.js'
import { ownerOf } from '../plan/initiative.js'
import { agreedLines } from '../plan/proposal.js'
import { policySummary, WITHOUT_WALLS } from '../policy/policy.js'
import { withInterruption } from '../run/interruption.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import { mainRoot } from '../shared/git.js'
import { printJson } from '../shared/output.js'
import { webUrl } from '../shared/web-url.js'
import { signalsStanding } from '../signals/sources.js'
import { factoryStanding } from '../state/factory.js'
import type { GoalState } from '../state/goals.js'
import { RunLogs } from '../state/kept-runs.js'
import { storeRoot } from '../state/location.js'
import { reviewsAtWork } from '../state/reviews.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, type Unreadable } from '../state/runs.js'
import { serviceLines, serviceStanding } from '../state/service.js'
import { eventsFile, type InvalidEvent, invalidEventLine } from '../state/store.js'
import { attentionOf } from './attention.js'
import { leftoverWorktrees, statusLeftoverLine } from './leftover-worktrees.js'
import { formatRuns, inOrder, type StatusRun, statusRuns } from './runs.js'
import { viewHint } from './view-hint.js'

const USAGE = 'wl status [--all] [--json]'

const ONE_USAGE = 'wl status <slug> [--json]'

/** Where the team follows a published plan. */
function publicationLines(publication: RunState['publication']): string[] {
  if (!publication) return []
  const { destination, milestone, issues } = publication
  return [
    `Published ${webUrl(destination) ? 'at' : 'through'} ${destination}`,
    ...(milestone ? [milestone, ...issues] : issues).map(
      ({ slice, evidence, url, file, title }) =>
        `- ${slice ?? 'milestone'}: ${url ?? file ?? title}${evidence === 'prepared' ? ' (prepared, not created)' : ''}`,
    ),
  ]
}

/** Where the team follows each launch: of the work, of its scopes, or of what a slice is part of. */
function boardAddresses(named: StatusRun[], shown: StatusRun[], all: StatusRun[]): string[] {
  const owners = named.flatMap((run) => ownerOf(run as RunState, all as RunState[]) ?? [])
  const scopes = shown.filter(({ scopeOf }) => named.some(({ id }) => id === scopeOf?.run))
  const found = new Map([...named, ...owners, ...scopes].map(({ slug, board }) => [slug, board]))
  return [...found].flatMap(([slug, board]) =>
    boardNotes(board).map((line) => `Board of ${slug}: ${line}`),
  )
}

const goalLines = (goals: (GoalSummary & { repo: string })[], all: boolean): string[] =>
  goals.map(
    (goal) =>
      `Goal ${goal.slug}${all ? ` in ${basename(goal.repo)}` : ''}: ${standingText(goal)}${goal.state === 'proposed' ? ' It waits for your agreement.' : ''}`,
  )

const signalsLine = ({ open, readAt }: { open: number; readAt?: string | null }, now: number) =>
  readAt
    ? `Signals: ${open} ${open === 1 ? 'deserves' : 'deserve'} a task and ${open === 1 ? 'has' : 'have'} none, read ${duration(Math.max(0, Math.round((now - Date.parse(readAt)) / 1000)))} ago. See wl signals.`
    : 'Signals: a source was never read. Read it with wl signals.'

const unreadLines = (
  store: string,
  events: readonly InvalidEvent[],
  runs: readonly Unreadable[],
): string[] => [
  ...events.map(invalidEventLine),
  ...runs.map(
    ({ run, problem }) =>
      `Run ${run} cannot be read: ${problem} Look at ${eventsFile(store, run)}.`,
  ),
]

export const statusCommand: Command = {
  summary: 'Show where each piece of work is',
  forms: [
    {
      usage: USAGE,
      schemas: ['status@2'],
      does: 'List the open work of this repository, what needs you first.',
      example: 'wl status',
    },
    {
      name: '<slug>',
      usage: ONE_USAGE,
      schemas: ['status@2'],
      does: 'Show one piece of work: its attempts, its checks, its reviews and what is next.',
      example: 'wl status clear-dates',
    },
  ],
  options: { all: 'The work of every repository, and not only of this one.' },
  async run(args, io) {
    const {
      values,
      positionals: [slug, ...extra],
    } = parse(args, { all: { type: 'boolean' }, json: { type: 'boolean' } }, USAGE, true)
    if (extra.length || (slug && values.all))
      throw usageError('Name one piece of work, or use --all without a name.', ONE_USAGE)
    const now = io.clock?.now() ?? Date.now()
    const store = storeRoot(io.env)
    const root = mainRoot(io.cwd)
    const all = values.all === true || root === null
    const invalidEvents: InvalidEvent[] = []
    const events = new RunLogs(store)
    const recordedGoals: GoalState[] = []
    const unreadable: Unreadable[] = []
    const recorded = listRuns(store, {
      repo: all ? undefined : (root ?? ''),
      invalidEvents,
      unreadable,
      events,
      goals: recordedGoals,
    })
    const everything = statusRuns(
      addCheckpointProgress(store, recorded),
      existsSync,
      successIn(store),
    ).map((run) => withInterruption(store, run))
    const named = everything.filter((run) => run.slug === slug && !run.replaced)
    // One that is over is in wl goal, as learned work is in wl log.
    const goals = recordedGoals
      .map((goal) => ({
        ...summaryOf(goal, attemptsOf(goal, recorded), now, patienceOf(goal.repo)),
        repo: goal.repo,
      }))
      .filter((goal) => (slug ? goal.slug === slug : goal.state !== 'ended'))
    if (slug && !named.length && !goals.length)
      throw noRunNamed(slug, {
        what: 'work *',
        next: 'check the name with wl status.',
        among: [...everything, ...recordedGoals],
      })
    // An initiative is told with its scopes and its slices.
    const runs = slug
      ? everything.filter(
          (run) =>
            named.includes(run) ||
            (!run.replaced &&
              named.some(({ id }) => id === run.partOf?.run || id === run.scopeOf?.run)),
        )
      : everything
    const roots = new Set(root ? [root] : [])
    for (const run of recorded) roots.add(run.repo)
    const leftovers = [...roots].flatMap((repo) =>
      leftoverWorktrees(repo, recorded, io.cwd, reviewsAtWork(store, repo)).map((worktree) => ({
        repo,
        worktree,
      })),
    )
    const policy = root ? policySummary(store, root) : null
    const factory = root ? factoryStanding(store, root) : null
    const service = root ? serviceStanding(store, root) : null
    const maintenance = root && !slug ? maintenanceStanding({ root, store }) : undefined
    const signals = root && !slug ? signalsStanding({ root, store }, io.env, now) : undefined
    const parked = root
      ? escalationsOf(store, openRuns(store, root, recorded), now).filter(({ ended }) => !ended)
      : []
    if (values.json) {
      printJson(io, 'wholeloop/status@2', {
        ...(policy?.policy ? { policy } : {}),
        ...(factory ? { factory } : {}),
        ...(service ? { factoryService: service } : {}),
        ...(maintenance ? { maintenance } : {}),
        ...(signals ? { signals } : {}),
        ...(parked.length ? { parked } : {}),
        ...(goals.length ? { goals: goals.map(({ repo: _repo, ...goal }) => goal) } : {}),
        scope: all ? 'all' : 'repository',
        runs: runs.map((run) => {
          const { group, since, spent } = attentionOf(run, () => events.get(run.id))
          return { ...run, group, since, ...(spent ? { spent } : {}) }
        }),
        ...(invalidEvents.length ? { invalidEvents } : {}),
        ...(leftovers.length
          ? { leftoverWorktrees: leftovers.map(({ worktree }) => worktree) }
          : {}),
      })
      return EXIT.ok
    }
    for (const line of unreadLines(store, invalidEvents, unreadable)) io.err(line)
    const invoke = skillInvoker(io.env, root)
    if (!runs.length && !goals.length)
      io.out(
        `No work ${all ? 'recorded' : 'in this repository'} yet. Start with ${invoke('wl-plan', '<idea>').command}.`,
      )
    const shown = all ? runs : runs.filter((run) => !run.replaced)
    const replaced = runs.length - shown.length
    if (shown.length) {
      shown.sort(inOrder)
      if (!values.all && root === null) io.out('Not inside a git repository; showing all work.\n')
      const requests = new Map(
        [...new Set(shown.map(({ repo }) => repo))].map((repo) => [
          repo,
          hostFor(repo, io.env).change,
        ]),
      )
      io.out(
        formatRuns(shown, all, invoke, (run) => requests.get(run.repo) ?? 'pull request', {
          events,
          now,
          among: everything,
        }),
      )
    }
    for (const line of goalLines(goals, all)) io.out(line)
    for (const { chosen, tracker } of named)
      if (chosen && tracker) io.out(`Item ${tracker.id} went before the rest for this: ${chosen}.`)
    for (const { criteria } of named)
      if (criteria) for (const line of agreedLines(criteria)) io.out(line)
    // The list has one short line for each piece of work, so what the person saw is told here (#593).
    if (slug)
      for (const { confirmations } of named)
        for (const line of personCheckLines(confirmations)) io.out(line)
    for (const { publication } of named)
      for (const line of publicationLines(publication)) io.out(line)
    for (const line of boardAddresses(named, runs, everything)) io.out(line)
    // The rest is about the repository and not about one piece of work.
    if (slug) return EXIT.ok
    // Who never let the factory work has no use for a policy that ended long ago.
    const [ends] = root && factory ? policyNotices({ root, store }, now) : []
    if (ends) io.out(`${ends.text} Next: ${ends.next}`)
    else if (policy?.warning) io.out(policy.warning)
    if (policy?.active && policy.policy?.withoutWalls) io.out(WITHOUT_WALLS)
    if (factory) io.out(`Factory ${factory.phase}.${factory.message ? ` ${factory.message}` : ''}`)
    for (const line of watchLines(factory, false)) io.out(line)
    for (const line of serviceLines(service, factory?.phase === 'stopping')) io.out(line)
    const { left = [], merges = [] } = factory?.watch ?? factory ?? {}
    for (const line of mergeLines(merges)) io.out(line)
    if (left.length)
      io.out(
        `${left.length} queued ${left.length === 1 ? 'item stays' : 'items stay'} for now. See why with wl factory next.`,
      )
    if (maintenance)
      io.out(
        maintenance.readAt
          ? `Maintenance: ${maintenance.open} open ${maintenance.open === 1 ? 'proposal' : 'proposals'}, read ${duration(Math.max(0, Math.round((now - Date.parse(maintenance.readAt)) / 1000)))} ago. See wl maintain.`
          : 'Maintenance: a routine was never read. Read it with wl maintain.',
      )
    if (signals) io.out(signalsLine(signals, now))
    for (const { repo, worktree } of leftovers)
      io.out(statusLeftoverLine(worktree, repo === root ? undefined : repo))
    if (replaced)
      io.out(`${replaced} earlier runs replaced by later ones: wl status --all lists them.`)
    const hint = values.all ? viewHint(store, io.env, invoke) : null
    if (hint) io.out(hint)
    return EXIT.ok
  },
}
