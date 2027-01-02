// One controller claims each eligible item. A stop signal closes intake without interrupting a build.

import type { GoalStop } from '../goal/intake.js'
import {
  activeOn,
  activePolicy,
  ask,
  budgetProblem,
  type Policy,
  usageFor,
} from '../policy/policy.js'
import { rehearsalNotices } from '../rehearse/record.js'
import { differentNotices, settleTasks } from '../seen/tasks.js'
import { factoryService, SERVICE, STARTS, startFactory } from '../service/command.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { requireRoot } from '../shared/root.js'
import { signalsPass } from '../signals/pass.js'
import {
  claimFactory,
  type FactoryState,
  readFactory,
  requestStop,
  saveFactory,
} from '../state/factory.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { readableRuns } from '../state/runs.js'
import { saveHold, serviceStanding } from '../state/service.js'
import { readRun } from '../state/store.js'
import { keepProofs } from '../view/proof/keep.js'
import { ACCEPT, acceptTask } from './accept.js'
import { lookAfterReady } from './after-ready.js'
import { beforeOwnWork, type Choice, chooseItems } from './choose.js'
import { onTracker } from './claims.js'
import { repeatComments } from './comment.js'
import { endedLines, endNow } from './end-now.js'
import { dayResumes, letThrough, openRuns, pauseLine, standing } from './escalation.js'
import { integrationPullRequest, prepareIntegration } from './integration.js'
import { moveCards } from './move.js'
import { NEXT, showNext } from './next.js'
import { parkedRuns } from './notify.js'
import { cause, type Factory } from './pass.js'
import { openIntake, type Pause, pausedNow } from './pause.js'
import { lookAtPulls } from './pulls.js'
import { grantedBindings, type Queued, readQueue } from './queue.js'
import { factoryReportFor, printFactory } from './report.js'
import { heldNotices } from './rollouts.js'
import { factorySetting } from './settings.js'
import { stayFactory } from './stay.js'
import {
  goalNotices,
  pauseNotices,
  policyNotices,
  queueNotices,
  reviewNotices,
  tellNotices,
} from './tell.js'
import { watchFactory } from './watch.js'
import { WATCH } from './watch-state.js'
import {
  advance,
  awaitsIntegration,
  type Candidate,
  goalsFor,
  goesLast,
  inPlace,
  ownWork,
  proposalsFor,
  requireChosenClients,
  requireIntake,
  signalsFor,
  take,
} from './work.js'

const START = 'wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]'
const REPORT = 'wl factory report [--since <date>] [--json]'
const STOP = 'wl factory stop [--now] [--json]'
const STAY =
  'wl factory --watch --stay [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]'
type Reason = NonNullable<FactoryState['reason']>

/** Ends everything, and then says what is left. The state of a factory that was ended by force is corrected here. */
async function stopNow(io: Io, root: string, store: string, json?: boolean) {
  const result = await endNow(root, store, io.env)
  const before = readFactory(store, root)
  if (before && before.phase !== 'stopped' && !result.left.length)
    saveFactory(store, root, {
      ...before,
      phase: 'stopped',
      reason: 'requested',
      message: 'You ended everything.',
    })
  if (json) printFactory(io, { ...factoryReportFor(root, store, io), endedNow: result }, true)
  else io.out([...endedLines(result), 'It stays stopped until wl factory start.'].join('\n'))
  return result.left.length ? EXIT.negative : EXIT.ok
}

async function intake(
  root: string,
  store: string,
  io: Io,
  grant: Policy,
  parallel: number,
  options: { client?: string; model?: string; json?: boolean },
) {
  requireIntake(root, io, grant)
  requireChosenClients({ root, store, io, options, usage: START }, grant)
  const { release: unlock } = claimFactory(store, root)
  const started = new Date().toISOString()
  const notes: string[] = []
  const before = readFactory(store, root)
  let integrationPull = before?.integrationPullRequest
  let reason: Reason = 'empty'
  let message = grant.queue
    ? 'No untaken items in the queue.'
    : 'Nothing that the policy lets the factory start.'
  let integrationPrepared = false
  let waits: Pick<Choice, 'left' | 'merges'> = { left: [], merges: [] }
  let queue: Queued[] = []
  let paused: Pause | undefined
  let goalStops: GoalStop[] = []
  const stop = (why: Reason, explanation: string) => {
    reason = why
    message = explanation
  }
  const state = (phase: FactoryState['phase']): FactoryState => ({
    phase,
    started,
    ...(phase === 'stopped' ? { reason, message } : {}),
    ...(integrationPull ? { integrationPullRequest: integrationPull } : {}),
    ...(notes.length ? { notes: [...new Set(notes)] } : {}),
    ...(paused ? { paused } : {}),
    ...(waits.left.length ? { left: waits.left } : {}),
    ...(waits.merges.length ? { merges: waits.merges } : {}),
  })
  const attached = () =>
    readableRuns(store, root).filter((run) => onTracker(run) || run.goalOf?.policy)
  const running = () => readFactory(store, root)?.phase === 'running'
  const authorized = () => {
    const current = activePolicy(store, root)
    if (current.id !== grant.id)
      return ask(
        'The repository policy changed during the factory run. Review the new policy and resume.',
      )
    return { current, ...grantedBindings(current, root, store) }
  }
  const factory: Factory = { root, store, io, usage: START, options, notes, authorized }
  const look = openIntake(factory)
  try {
    saveFactory(store, root, state('running'))
    // Before the queue, so that a task made now can already be in it.
    await signalsPass(factory, grant, io.env, io.clock?.now() ?? Date.now(), notes)
    try {
      const binding = authorized().queue
      queue = binding ? await readQueue(root, io.env, binding.source, notes) : []
    } catch (error) {
      stop('queue', cause(error))
      return EXIT.refused
    }
    if (!running()) {
      stop('requested', 'Intake stopped at the person’s request.')
      return EXIT.ok
    }
    if (
      grant.until === 'integrated' &&
      (queue.length || grant.goals?.length || attached().some(({ ready }) => ready))
    ) {
      try {
        prepareIntegration(root, store, io, grant)
        integrationPrepared = true
      } catch (error) {
        stop('integration', cause(error))
        return EXIT.refused
      }
      // A person who recorded a clear review changed the evidence. Unanswered work stays stopped.
      for (const run of attached())
        if (running() && awaitsIntegration(run, grant)) await advance(factory, run.slug)
    }
    // What is already open goes before anything new.
    const pulls = lookAtPulls(factory, grant)
    const at = io.clock?.now() ?? Date.now()
    await settleTasks(factory, grant)
    const after = await lookAfterReady(factory, grant, pulls, {
      spent: Boolean(budgetProblem(grant, usageFor(grant, store, io.env), false)),
      now: at,
    })
    if (after.harm) {
      paused = pausedNow(after.harm, before?.watch?.paused ?? before?.paused, at)
      stop('queue', pauseLine(paused))
    }
    await moveCards(factory)
    await repeatComments(factory)
    const reading = { root, store, env: io.env, said: new Map() }
    const offered = new Set<string>()
    const itemsNow = (current: Policy): Candidate[] => {
      const { free, left, merges } = chooseItems({ queue, grant: current, reading, notes })
      waits = { left, merges }
      return free.filter(({ item }) => !offered.has(item.id))
    }
    const isItem = (entry: Candidate | RunState) => !('slug' in entry) && !ownWork(entry)
    const goals = await goalsFor(factory, grant, io.clock?.now() ?? Date.now())
    goalStops = goals.stops
    const own = inPlace([
      ...signalsFor(factory, grant, io.clock?.now() ?? Date.now()),
      ...goals.work,
    ])
    let remaining: (Candidate | RunState)[] = [
      ...pulls.due,
      ...after.due,
      ...openRuns(store, root).filter(
        (run) =>
          letThrough(run, standing(run, readRun(store, run.id))) ||
          dayResumes(run, io.clock?.now() ?? Date.now()),
      ),
      ...own.filter((entry) => !goesLast(entry)),
      ...itemsNow(grant),
      ...own.filter(goesLast),
      ...(await proposalsFor(factory, grant, io.clock?.now() ?? Date.now())),
    ]
    while (remaining.length) {
      if (!running()) {
        stop('requested', 'Intake stopped at the person’s request.')
        break
      }
      let current: Policy
      try {
        current = authorized().current
      } catch (error) {
        stop('policy', cause(error))
        break
      }
      let chosen = options
      if (remaining.some((entry) => !('slug' in entry))) {
        const now = io.clock?.now() ?? Date.now()
        const found = await look.look(current, now)
        if (found.paused) {
          paused = pausedNow(found.paused, before?.watch?.paused ?? before?.paused, now)
          stop('queue', pauseLine(paused))
          remaining = remaining.filter((entry) => 'slug' in entry)
          continue
        }
        chosen = found.options
      }
      const usage = usageFor(current, store, io.env)
      const today = new Date().toISOString().slice(0, 10)
      // A run that already counts today does not take the place of another one.
      const adds = (entry: Candidate | RunState) => !('slug' in entry && activeOn(entry, today))
      const limit = budgetProblem(current, usage, remaining.slice(0, 1).some(adds))
      if (limit) {
        stop('limit', limit)
        break
      }
      const lanes = current.until === 'integrated' ? 1 : parallel
      const tokens = current.tokens.day - (usage.day.tokens ?? 0)
      const seconds = current.seconds.day - usage.day.seconds
      const selected: (Candidate | RunState)[] = []
      let runs = current.runs - usage.day.runs
      for (const entry of remaining) {
        if (selected.length >= Math.min(lanes, tokens, seconds) || (adds(entry) && runs-- < 1))
          break
        selected.push(entry)
      }
      remaining.splice(0, selected.length)
      for (const entry of selected)
        if (!('slug' in entry) && isItem(entry)) offered.add(entry.item.id)
      // Give each simultaneous run a share of the remaining budget before any native turn starts.
      const share = {
        tokens: Math.floor(tokens / selected.length),
        seconds: Math.floor(seconds / selected.length),
      }
      await Promise.all(
        selected.map(async (entry) => {
          if (!running()) return
          if (!('slug' in entry))
            return await take({ ...factory, options: chosen }, entry, current, share)
          // It is measured from its first turn, so its share starts at what it has spent.
          const { current: spent } = usageFor(current, store, io.env, entry)
          await advance(factory, entry.slug, {
            share: {
              tokens: (spent.tokens ?? 0) + share.tokens,
              seconds: spent.seconds + share.seconds,
            },
          })
        }),
      )
      // What just ended can be what another item waited for.
      if (waits.left.length && !paused) {
        const others = remaining.filter((entry) => !isItem(entry))
        remaining = beforeOwnWork(
          others,
          itemsNow(current),
          (entry) => !('slug' in entry) && goesLast(entry),
        )
      }
    }
    if (reason === 'empty' && waits.left.length)
      stop('empty', 'Nothing else in the queue can start now.')
    const seen = [...pulls.parked, ...after.parked, ...pulls.due, ...after.due]
    const { due } = parkedRuns(io, store, root, seen, true, notes)
    const now = io.clock?.now() ?? Date.now()
    await tellNotices(
      { root, store, io },
      {
        ...{ now, retry: true, notes, parked: due },
        known: {
          policy: [
            ...policyNotices({ root, store }, now),
            ...rehearsalNotices({ root, store, env: io.env }, grant),
          ],
          paused: [
            ...pauseNotices(paused),
            ...(after.notices ?? []),
            ...heldNotices(readableRuns(store, root)),
            ...queueNotices(waits.left, queue, grant.id),
            ...differentNotices(root, store),
          ],
          review: reviewNotices({ root, store }, waits.merges),
          goal: goalNotices(goalStops),
        },
      },
    )
    if (!running()) stop('requested', 'Intake stopped at the person’s request.')
    return EXIT.ok
  } finally {
    try {
      if (integrationPrepared)
        integrationPull = integrationPullRequest(root, store, io, grant) ?? integrationPull
    } catch (error) {
      notes.push(cause(error))
    } finally {
      keepProofs({ root, store, env: io.env, now: io.clock?.now() ?? Date.now() }, notes)
      saveFactory(store, root, state('stopped'))
      unlock()
      printFactory(io, factoryReportFor(root, store, io, Date.parse(started)), options.json)
    }
  }
}

export const factoryCommand: Command = {
  summary: 'Take queued items through the repository policy',
  forms: [
    {
      usage: START,
      schemas: ['factory@1'],
      does: 'Look once at the queue, and take what the policy allows as far as it can go.',
      example: 'wl factory',
    },
    {
      name: '--watch',
      usage: WATCH,
      schemas: ['factory@1'],
      does: 'Look again every few minutes, until the policy ends or the limits of the day are spent.',
    },
    {
      name: '--watch --stay',
      usage: STAY,
      does: 'Do not end either when the limits of the day are spent. For a service.',
    },
    {
      usage: NEXT,
      schemas: ['factory-next@1'],
      does: 'Say what the next look would take, and why. It starts nothing.',
      example: 'wl factory next',
    },
    {
      usage: ACCEPT,
      schemas: ['factory-accept@1'],
      does: 'Read a task of somebody that queue-authors leaves out, and let the factory take it.',
    },
    {
      usage: REPORT,
      schemas: ['factory@1'],
      does: 'Tell what the factory did, and what waits for you.',
      example: 'wl factory report',
    },
    {
      usage: STOP,
      schemas: ['factory@1'],
      does: 'Take nothing new. What is at work ends first, or at once with --now.',
    },
    {
      usage: STARTS,
      schemas: ['factory@1'],
      does: 'Take work again after a stop or a pause.',
    },
    {
      usage: SERVICE[0],
      schemas: ['factory-service@1'],
      does: 'Say whether the service that keeps the factory at work is running.',
    },
    {
      usage: SERVICE[1],
      schemas: ['factory-service@1'],
      does: 'Keep the factory at work after you close the terminal or restart.',
    },
    {
      usage: SERVICE[2],
      schemas: ['factory-service@1'],
      does: 'Stop that service and remove its file.',
    },
    {
      usage: SERVICE[3],
      schemas: ['factory-service-check@1'],
      does: 'Prove that the client works without a terminal, as the service needs.',
    },
  ],
  options: {
    watch: 'Look again, instead of only once.',
    stay: 'Wait for the next day, or for a new policy, instead of ending.',
    parallel: 'How many tasks at the same time. Without it, factory-parallel.',
    interval: 'The minutes between two looks. Without it, factory-interval.',
    client: 'The client for this time. Without it, the one of your settings.',
    model: 'The model for this time. Without it, the one of your settings.',
    preview: 'Show the task and what would run it, and accept nothing.',
    now: 'End what is at work too, in ten seconds at most.',
    since: 'From this day, as in 2027-01-31. Without it, everything.',
    apply: 'Do it. Without it, wl only shows what it would do.',
  },
  negative:
    'Something could not be ended. The service is not running, or the client does not work without a terminal.',
  async run(args, io) {
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const [sub, ...remaining] = args
    if (sub === 'report') {
      const { values } = parse(
        remaining,
        { since: { type: 'string' }, json: { type: 'boolean' } },
        REPORT,
      )
      const since = values.since ? Date.parse(values.since) : 0
      if (!Number.isFinite(since)) throw usageError('Use an ISO date for --since.', REPORT)
      printFactory(io, factoryReportFor(root, store, io, since), values.json)
      return EXIT.ok
    }
    if (sub === 'next') return showNext(remaining, io, root, store)
    if (sub === 'accept') return acceptTask(remaining, io, root, store)
    if (sub === 'stop') {
      const { values } = parse(
        remaining,
        { now: { type: 'boolean' }, json: { type: 'boolean' } },
        STOP,
      )
      requestStop(store, root)
      saveHold(store, root, true, values.now)
      if (values.now) return stopNow(io, root, store, values.json)
      printFactory(io, factoryReportFor(root, store, io), values.json)
      const service = serviceStanding(store, root)
      if (!values.json && service && !service.stale && service.state !== 'ended')
        io.out('It stays stopped, also after a restart, until wl factory start.')
      return EXIT.ok
    }
    if (sub === 'start') return startFactory(remaining, io, root)
    if (sub === 'service') return factoryService(remaining, io, root)
    const { values } = parse(
      args,
      {
        watch: { type: 'boolean' },
        stay: { type: 'boolean' },
        interval: { type: 'string' },
        parallel: { type: 'string' },
        client: { type: 'string' },
        model: { type: 'string' },
        json: { type: 'boolean' },
      },
      START,
    )
    const interval = Number(values.interval ?? factorySetting(root, store, 'factory-interval'))
    if (!(interval > 0) || interval > 1440)
      throw usageError('Choose an interval between 0 and 1440 minutes.', WATCH)
    const chosen = values.parallel === undefined ? undefined : Number(values.parallel)
    if (values.stay) {
      if (!values.watch || values.json)
        throw usageError('--stay belongs to --watch, and has no end to print as JSON.', STAY)
      if (chosen !== undefined && !(Number.isSafeInteger(chosen) && chosen > 0))
        throw usageError('Choose a parallel count of 1 or more.', STAY)
      const { client, model } = values
      return stayFactory({
        ...{ root, store, io, options: { client, model } },
        ...(values.interval === undefined ? {} : { interval }),
        ...(chosen === undefined ? {} : { parallel: chosen }),
      })
    }
    let grant: Policy
    try {
      grant = activePolicy(store, root)
    } catch (error) {
      // A pass that a scheduler starts has nobody to read this.
      const now = io.clock?.now() ?? Date.now()
      const policy = policyNotices({ root, store }, now)
      await tellNotices({ root, store, io }, { now, retry: true, known: { policy } })
      throw error
    }
    // A setting is for every policy, so a smaller one only lowers it.
    const parallel = chosen ?? Math.min(factorySetting(root, store, 'factory-parallel'), grant.runs)
    if (!Number.isSafeInteger(parallel) || parallel < 1 || parallel > grant.runs)
      throw usageError(
        `Choose a parallel count between 1 and the policy’s ${grant.runs} daily runs.`,
        START,
      )
    if (!values.watch) {
      if (values.interval !== undefined) throw usageError('--interval belongs to --watch.', WATCH)
      return intake(root, store, io, grant, parallel, values)
    }
    return watchFactory({ root, store, io, grant, parallel, interval, options: values })
  },
}
