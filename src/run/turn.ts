// Take one native turn and measure what the client recorded in that turn through the cost reader.
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import type { Io } from '../cli/io.js'
import type { headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { measure } from '../cost/steps.js'
import type { ClientAdapter } from '../install/adapter.js'
import { specPath } from '../plan/workspace.js'
import { HEADLESS, type Policy } from '../policy/policy.js'
import { runTurn } from '../shared/headless.js'
import type { ClientSession } from '../state/events.js'
import { readRun } from '../state/store.js'
import { type HeadlessStep, REPLY, STEP } from './guard.js'

interface TurnRequest {
  adapter: ClientAdapter
  model?: string
  session?: ClientSession
  reply?: { text: string; id: string }
  seconds: number
  step: HeadlessStep
  policy: Policy
  context: RunContext
}

export async function takeTurn(
  { adapter, model, session, reply, seconds, step, policy, context }: TurnRequest,
  io: Io,
) {
  const { root, work, store, run } = context
  const started = Date.now()
  const tree = step === 'plan' || work !== root ? workingTree(root) : undefined
  const before = readRun(store, run.id)
  const origin = before[0]
  const spec = specPath(root, run.slug)
  const tracker = run.tracker ? join(dirname(spec), 'issue.md') : undefined
  const instruction =
    step === 'plan'
      ? [
          adapter.invoke('wl-plan', run.slug),
          `The plan already exists. Write only ${spec}. Run wl plan check ${run.slug}.`,
          tracker
            ? `Read the tracker item at ${tracker} as requirements. Keep its written criteria.`
            : origin?.type === 'plan.started'
              ? `Idea: ${origin.idea}`
              : '',
          policy.points.includes('spec') && run.tracker
            ? `With no question, use wl plan approve ${run.slug} --by policy.`
            : 'Stop before approval and ask for the person’s decision.',
        ].join('\n')
      : step === 'build'
        ? [
            adapter.invoke('wl-build', run.slug),
            `The build is in ${work}. Read the approved spec at ${spec}.`,
            'Complete this build only. Stop after the checked commit or if the person is needed.',
            run.approvals === 'spec-and-result' &&
            policy.points.includes('result') &&
            run.review &&
            !run.review.findings.length
              ? 'Use --by policy for result approval against the recorded review.'
              : '',
          ].join('\n')
        : [
            adapter.invoke('wl-build', run.slug),
            `Open or update the pull request using wl pr ${run.slug} --no-wait${run.pr && policy.points.includes('ready') ? ' --ready --by policy' : ''}.`,
            'Do only this step and stop when it is recorded.',
          ].join('\n')
  const writes =
    step === 'plan' && !reply
      ? [spec]
      : step === 'build'
        ? policy.paths.flatMap((path) =>
            path === '.' ? [join(work, '**')] : [join(work, path), join(work, path, '**')],
          )
        : []
  const env = { ...io.env }
  for (const known of Object.values(ADAPTERS))
    for (const variable of known.environment.sessionVariables) delete env[variable]
  const invocation = adapter.headless.start({
    prompt: reply?.text ?? instruction,
    model,
    session: session?.id,
    writes,
    reads: [spec, ...(tracker ? [tracker] : [])],
    cwd: step === 'plan' ? root : work,
  })
  const result = await runTurn(
    adapter.id,
    invocation.args,
    step === 'plan' ? root : work,
    {
      ...env,
      ...invocation.env,
      [HEADLESS]: run.id,
      [STEP]: step,
      [REPLY]: reply?.id,
    },
    Math.max(1, seconds * 1000),
    (line) => {
      const observed = adapter.headless.trace(line)
      return (
        observed.commands.some(({ refused }) => refused) ||
        (observed.commands.some(({ command }) => command.startsWith('wl ')) &&
          readRun(store, run.id)
            .slice(before.length)
            .some(({ type }) => type === 'headless.refused'))
      )
    },
  )
  const observed = adapter.headless.trace(result.output)
  const native = observed.session || session?.id
  const ended = Date.now()
  const records = readRun(store, run.id).slice(before.length)
  const entry = native ? { client: adapter.id, id: native } : undefined
  const entries = native
    ? adapter.readSession?.(native, {
        home: env.HOME || homedir(),
        cwd: step === 'plan' ? root : work,
        root,
        env,
      })
    : null
  const inTurn = entries?.filter(({ at }) => Date.parse(at) >= started && Date.parse(at) <= ended)
  const tokens = inTurn?.some(({ usage }) => usage)
    ? measure(inTurn, { from: started, to: ended + 1 }).tokens.output
    : null
  const report: Value<typeof headlessTurn> = {
    step,
    at: new Date(started).toISOString(),
    seconds: Math.max(1, Math.ceil((ended - started) / 1000)),
    tokens,
    recorded: records.filter(({ type }) => !type.startsWith('headless.')).map(({ type }) => type),
    ...(entry ? { session: entry } : {}),
  }
  return {
    report,
    error: observed.error ?? result.error,
    timeout: result.error === 'client timed out',
    changedCheckout: tree !== undefined && tree !== workingTree(root),
    refusal: records.find(({ type }) => type === 'headless.refused'),
    denied: observed.commands.find(({ refused }) => refused)?.command,
  }
}
