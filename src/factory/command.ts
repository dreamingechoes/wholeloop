// One controller claims each eligible item. A stop signal closes intake without interrupting a build.
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadRun } from '../build/context.js'
import { requireRoot } from '../check/command.js'
import { readConfig, worktreesOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { hostFor } from '../hosts/index.js'
import { startPlan } from '../plan/command.js'
import { isWorkType, slugProblem, taskSlug } from '../plan/naming.js'
import { specPath } from '../plan/workspace.js'
import { activePolicy, ask, budgetProblem, type Policy, usageFor } from '../policy/policy.js'
import { drive, endpoint } from '../run/command.js'
import { openPlanWorktree } from '../run/workspace.js'
import { type FactoryState, readFactory, saveFactory } from '../state/factory.js'
import { storeRoot } from '../state/location.js'
import { findRun, listRuns } from '../state/runs.js'
import { appendEvent, lockRepositoryTask } from '../state/store.js'
import { availableItem } from './claims.js'
import { integrateRun, integrationPullRequest, prepareIntegration } from './integration.js'
import { commentOnTask, readQueue, type Task, taskBindings } from './queue.js'
import { factoryReportFor, printFactory } from './report.js'

const START = 'wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]'
const REPORT = 'wl factory report [--since <date>] [--json]'
const STOP = 'wl factory stop [--json]'
type Reason = NonNullable<FactoryState['reason']>

function cause(error: unknown) {
  return error instanceof CliError ? error.message : 'A repository command failed.'
}

function workFrom(item: Task, grant: Policy, root: string, store: string, requeued: boolean) {
  const kind =
    /^Type:\s*(\w+)\s*$/im.exec(item.body)?.[1]?.toLowerCase() ??
    (grant.kinds.length === 1 ? grant.kinds[0] : undefined)
  if (!kind || !isWorkType(kind) || !grant.kinds.includes(kind))
    return ask(`Item ${item.id} needs one work type covered by the policy.`)
  const initiative = /^Initiative:\s*([a-z0-9-]+)\s*$/im.exec(item.body)?.[1]
  const slice = /^Slice:\s*([a-z0-9-]+)\s*$/im.exec(item.body)?.[1]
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

async function intake(
  root: string,
  store: string,
  io: Io,
  grant: Policy,
  parallel: number,
  options: { client?: string; model?: string; json?: boolean },
) {
  if (grant.until === 'integrated' && !hostFor(root, io.env).integration)
    return ask('Factory integration needs GitHub for now.')
  if (!worktreesOn(readConfig(root)))
    return ask('The factory needs worktrees enabled in this repository.')
  const unlock =
    lockRepositoryTask(store, root, 'factory') ??
    ask('A factory already has this repository’s queue.')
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
  const trackStop = (slug: string, error: unknown) => {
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
  const finishComment = async (slug: string) => {
    const run = findRun(store, root, slug)
    if (!run?.tracker || run.trackerComment) return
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
      ].join('\n'),
    )
    appendEvent(store, run.id, root, {
      type: 'factory.commented',
      state: sent ? 'sent' : 'unconfirmed',
    })
  }
  const advance = async (slug: string, share?: { tokens: number; seconds: number }) => {
    try {
      const current = authorized().current
      const run = findRun(store, root, slug)
      if (!run?.integrated) await drive(slug, io, { ...options, share })
      const checked = findRun(store, root, slug)
      if (current.until === 'integrated' && checked?.ready && !checked.integrated)
        integrateRun(io, slug, current)
    } catch (error) {
      trackStop(slug, error)
    }
    try {
      await finishComment(slug)
    } catch (error) {
      notes.push(`${slug}: ${cause(error)}`)
    }
  }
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
        if (
          running() &&
          run.integrationBase === grant.integration &&
          !run.integrated &&
          !['dropped', 'closed'].includes(run.phase) &&
          (run.ready ||
            (run.pr &&
              run.review &&
              !run.review.findings.length &&
              run.review.tree === run.committedTree))
        )
          await advance(run.slug)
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
        selected.map(async ({ item, earlier }) => {
          if (!running()) return
          let slug: string | undefined
          try {
            const work = workFrom(item, current, root, store, Boolean(earlier))
            slug = work.slug
            const quiet = { ...io, out() {}, err() {} }
            await startPlan(
              [
                '--type',
                work.kind,
                ...(work.initiative ? ['--in', work.initiative] : []),
                '--',
                slug,
                item.title,
              ],
              quiet,
              {
                tracker: item,
                integrationBase: current.integration ?? undefined,
                ...(earlier ? { requeuedFrom: { run: earlier.id, slug: earlier.slug } } : {}),
                ...(work.slice && work.slice !== slug ? { sliceSlug: work.slice } : {}),
              },
            )
            openPlanWorktree(loadRun(io, slug, START))
            await advance(slug, share)
          } catch (error) {
            if (slug && findRun(store, root, slug)?.tracker?.id === item.id) trackStop(slug, error)
            else notes.push(`Item ${item.id}: ${cause(error)}`)
          }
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
  usage: [START, REPORT, STOP],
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
      const previous = readFactory(store, root)
      if (previous?.phase === 'running')
        saveFactory(store, root, { ...previous, phase: 'stopping' })
      printFactory(io, factoryReportFor(root, store, io), values.json)
      return EXIT.ok
    }
    const { values } = parse(
      args,
      {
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
    return intake(root, store, io, grant, parallel, values)
  },
}
