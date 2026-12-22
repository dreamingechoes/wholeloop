// One controller claims each eligible item. A stop signal closes intake without interrupting a build.
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { activePolicy, ask, budgetProblem, type Policy, usageFor } from '../policy/policy.js'
import {
  claimFactory,
  type FactoryState,
  readFactory,
  requestStop,
  saveFactory,
} from '../state/factory.js'
import { storeRoot } from '../state/location.js'
import { listRuns } from '../state/runs.js'
import { availableItem } from './claims.js'
import { integrationPullRequest, prepareIntegration } from './integration.js'
import { readQueue, type Task, taskBindings } from './queue.js'
import { factoryReportFor, printFactory } from './report.js'
import { WATCH, watchFactory } from './watch.js'
import {
  advance,
  awaitsIntegration,
  cause,
  type Factory,
  requireChosenClients,
  requireIntake,
  take,
} from './work.js'

const START = 'wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]'
const REPORT = 'wl factory report [--since <date>] [--json]'
const STOP = 'wl factory stop [--json]'
type Reason = NonNullable<FactoryState['reason']>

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
  let integrationPull = readFactory(store, root)?.integrationPullRequest
  let reason: Reason = 'empty'
  let message = 'No untaken items in the queue.'
  let integrationPrepared = false
  const stop = (why: Reason, explanation: string) => {
    reason = why
    message = explanation
  }
  const state = (phase: FactoryState['phase']): FactoryState => ({
    phase,
    started,
    ...(phase === 'stopped' ? { reason, message } : {}),
    ...(integrationPull ? { integrationPullRequest: integrationPull } : {}),
    ...(notes.length ? { notes } : {}),
  })
  const attached = () => listRuns(store, { repo: root }).filter((run) => run.tracker)
  const running = () => readFactory(store, root)?.phase === 'running'
  const authorized = () => {
    const current = activePolicy(store, root)
    const bindings = taskBindings(root, store)
    if (current.id !== grant.id)
      return ask(
        'The repository policy changed during the factory run. Review the new policy and resume.',
      )
    if (!bindings.queue || !bindings.fingerprint || current.queue !== bindings.fingerprint)
      return ask(
        'The task bindings changed or were never granted. Review them and grant a policy again.',
      )
    return { current, queue: bindings.queue, comment: bindings.comment }
  }
  const factory: Factory = { root, store, io, usage: START, options, notes, authorized }
  try {
    saveFactory(store, root, state('running'))
    let queue: Task[]
    try {
      const binding = authorized().queue
      queue = await readQueue(root, io.env, binding.source)
    } catch (error) {
      stop('queue', cause(error))
      return EXIT.refused
    }
    if (!running()) {
      stop('requested', 'Intake stopped at the person’s request.')
      return EXIT.ok
    }
    if (grant.until === 'integrated' && (queue.length || attached().some(({ ready }) => ready))) {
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
    const history = attached()
    const remaining = queue.flatMap((item) =>
      availableItem(item, history, root, store, io.env, notes),
    )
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
      const usage = usageFor(current, store, io.env)
      const limit = budgetProblem(current, usage, true)
      if (limit) {
        stop('limit', limit)
        break
      }
      const lanes = current.until === 'integrated' ? 1 : parallel
      const tokens = current.tokens.day - (usage.day.tokens ?? 0)
      const seconds = current.seconds.day - usage.day.seconds
      const selected = remaining.splice(
        0,
        Math.min(lanes, tokens, seconds, current.runs - usage.day.runs),
      )
      // Give each simultaneous run a share of the remaining budget before any native turn starts.
      const share = {
        tokens: Math.floor(tokens / selected.length),
        seconds: Math.floor(seconds / selected.length),
      }
      await Promise.all(
        selected.map(async (candidate) => {
          if (running()) await take(factory, candidate, current, share)
        }),
      )
    }
    if (!running()) stop('requested', 'Intake stopped at the person’s request.')
    return EXIT.ok
  } finally {
    try {
      if (integrationPrepared)
        integrationPull = integrationPullRequest(root, store, io, grant) ?? integrationPull
    } catch (error) {
      notes.push(cause(error))
    } finally {
      saveFactory(store, root, state('stopped'))
      unlock()
      printFactory(io, factoryReportFor(root, store, io, Date.parse(started)), options.json)
    }
  }
}

export const factoryCommand: Command = {
  summary: 'Take queued items through the repository policy',
  usage: [START, WATCH, REPORT, STOP],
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
    if (sub === 'stop') {
      const { values } = parse(remaining, { json: { type: 'boolean' } }, STOP)
      requestStop(store, root)
      printFactory(io, factoryReportFor(root, store, io), values.json)
      return EXIT.ok
    }
    const { values } = parse(
      args,
      {
        watch: { type: 'boolean' },
        interval: { type: 'string' },
        parallel: { type: 'string' },
        client: { type: 'string' },
        model: { type: 'string' },
        json: { type: 'boolean' },
      },
      START,
    )
    const grant = activePolicy(store, root)
    const parallel = Number(values.parallel ?? '1')
    if (!Number.isSafeInteger(parallel) || parallel < 1 || parallel > grant.runs)
      throw usageError(
        `Choose a parallel count between 1 and the policy’s ${grant.runs} daily runs.`,
        START,
      )
    if (!values.watch) {
      if (values.interval !== undefined) throw usageError('--interval belongs to --watch.', WATCH)
      return intake(root, store, io, grant, parallel, values)
    }
    const interval = Number(values.interval ?? '5')
    if (!(interval > 0) || interval > 1440)
      throw usageError('Choose an interval between 0 and 1440 minutes.', WATCH)
    return watchFactory({ root, store, io, grant, parallel, interval, options: values })
  },
}
