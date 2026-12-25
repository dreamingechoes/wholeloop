// The pull request step needs no model: wl already knows the command. It still runs as a process of
// its own, with a turn's restrictions, so the guard, the limits and a crash treat it like any other
// step, and a slow push never holds up the other runs of a factory.
import { agentEnvironment } from '../agent/environment.js'
import type { RunContext } from '../build/context.js'
import type { Io } from '../cli/io.js'
import type { headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import type { Policy } from '../policy/policy.js'
import { runTurn } from '../shared/headless.js'
import { forIsolatedTurn } from '../shared/isolated.js'
import { processStart } from '../shared/processes.js'
import type { NewEvent } from '../state/events.js'
import { appendEvent, readRun } from '../state/store.js'
import { stepLimits, withoutSessions } from './guard.js'

/** Open or update the pull request, and mark it ready when the policy covers that. */
export async function publish(
  { context, policy, seconds }: { context: RunContext; policy: Policy; seconds: number },
  io: Io,
) {
  const { root, work, store, run } = context
  const started = Date.now()
  const before = readRun(store, run.id).length
  const record = (event: NewEvent) => appendEvent(store, run.id, root, event)
  const ready = run.pr?.head === run.commit && policy.points.includes('ready')
  record({
    type: 'headless.turn-started',
    step: 'pull request',
    reserved: { tokens: 0, seconds },
  })
  const env = withoutSessions(io.env)
  const environment = agentEnvironment(root, env)
  // The push would run the hooks of a checkout that was written somewhere else.
  const own = environment ? forIsolatedTurn(env, environment.location) : env
  const result = await runTurn(
    'wl',
    ['pr', run.slug, '--no-wait', ...(ready ? ['--ready', '--by', 'policy'] : [])],
    work,
    { ...own, ...stepLimits(run.id, 'pull request', policy) },
    Math.max(1, seconds * 1000),
    undefined,
    (pid) => {
      const start = processStart(pid)
      record({ type: 'headless.client', pid, ...(start ? { process: start } : {}) })
    },
  )
  const records = readRun(store, run.id).slice(before)
  const report: Value<typeof headlessTurn> = {
    step: 'pull request',
    at: new Date(started).toISOString(),
    seconds: Math.max(1, Math.ceil((Date.now() - started) / 1000)),
    tokens: 0,
    recorded: records.filter(({ type }) => !type.startsWith('headless.')).map(({ type }) => type),
  }
  return {
    report,
    error:
      result.error === 'ENOENT'
        ? 'wl is not on the PATH.'
        : result.error?.replace(/^client (?=timed out$|interrupted$|exited )/, 'wl pr '),
    timeout: result.error === 'client timed out',
    changedCheckout: false,
    refusal: records.find(({ type }) => type === 'headless.refused'),
    denied: undefined,
    correction: undefined,
  }
}
