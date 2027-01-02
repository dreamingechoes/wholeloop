// One turn that can only read and record, as the review of a change needs for each question. What it
// spent is measured here, so that nobody has to believe what the client says about itself.

import { homedir } from 'node:os'
import { agentEnvironment } from '../agent/environment.js'
import { keepSession, openHome } from '../agent/records.js'
import { duration } from '../cost/report.js'
import { outputTokens } from '../cost/steps.js'
import type { AdapterContext, ClientAdapter, TurnTool } from '../install/adapter.js'
import { type ProcessRecord, processStart } from '../shared/processes.js'
import type { ClientSession } from '../state/events.js'
import { agentTurn } from './agent-turn.js'
import { withoutSessions } from './guard.js'
import { PART_USED, partUsed } from './part.js'
import { clientProblem, environmentProblem, type ProjectProblem } from './project-problem.js'
import { silenceOf, silentText } from './silence.js'
import { turnEntries, usedTokens } from './turn-usage.js'

interface ReaderTurn {
  adapter: ClientAdapter
  model: string | null
  prompt: string
  /** The checkout that it reads. */
  work: string
  root: string
  store: string
  env: NodeJS.ProcessEnv
  /** What tells the wl commands of the turn which work they record for. */
  marks: NodeJS.ProcessEnv
  /** Its source is the web, and nothing else. */
  pages?: boolean
  /** The one tool that it may use. */
  tool?: TurnTool
  limit: number
  /** The output tokens that it can use. Without them, only its time ends it. */
  tokens?: number | undefined
  /** The work that it belongs to, for a turn that runs where run.agent says. Without it, it runs here. */
  place?: { id: string; home: string }
  // A client can write usage before the parent identifies its process. Recovery needs the
  // same lower bound as the completed turn, even if a concurrent reader delays the save.
  started?(leader: ProcessRecord & { at: string }): void
  conversation?(session: string): void
}

export interface Read {
  /** A complete tool trace distinguishes a skipped inspection from missing telemetry. */
  inspectedFile?: boolean
  at: string
  seconds: number
  tokens: number | null
  session?: ClientSession
  /** The last thing that it said, for a turn whose answer is a message. */
  message?: string
  /** wl was asked to stop, so nothing that follows from this turn should start. */
  interrupted: boolean
  /** Its client stopped working. */
  silent?: true
  /** Why the turn may have ended early. The records say whether it did its work. */
  problem?: string
  /** That no other turn of this client would have worked either. */
  project?: ProjectProblem
  /** Where its client ran, when it was not on this machine. */
  environment?: string
}

const MINUTE = 60_000
const short = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300)

/**
 * One turn that is not allowed to write files. A client that fails comes back with a `problem`, and
 * with a `project` when any other turn would fail too. What the reader found is not here: it is
 * only what it recorded with `wl`.
 */
export async function readOnlyTurn(turn: ReaderTurn): Promise<Read> {
  const first = await readOnce(turn)
  const rest = turn.limit - first.seconds * 1000
  // One connection that never ended says nothing of the client, so it has one more turn in the time left.
  if (!first.silent || first.interrupted || rest < MINUTE) return first
  // A turn without numbers can have used everything that it had.
  const left = turn.tokens === undefined ? undefined : turn.tokens - (first.tokens ?? turn.tokens)
  if (left !== undefined && left < 1) return first
  const second = await readOnce({ ...turn, limit: rest, tokens: left })
  return {
    ...second,
    at: first.at,
    seconds: first.seconds + second.seconds,
    tokens: first.tokens === null || second.tokens === null ? null : first.tokens + second.tokens,
  }
}

async function readOnce(turn: ReaderTurn): Promise<Read> {
  const { adapter, model, work, root, store, limit } = turn
  const env = withoutSessions(turn.env)
  const { place } = turn
  const environment = place ? agentEnvironment(root, env) : null
  const context: AdapterContext =
    environment && place
      ? openHome(store, place.home, adapter, { root, cwd: work })
      : { home: env.HOME || homedir(), env, root, cwd: work }
  const seen = { cwd: work, roots: [root, store] }
  const invocation = adapter.headless.start({
    prompt: turn.prompt,
    model: model ?? undefined,
    writes: [],
    pages: turn.pages ?? false,
    cwd: work,
    ...(turn.tool ? { tool: turn.tool } : {}),
  })
  const from = Date.now()
  const at = new Date(from).toISOString()
  let told: string | undefined
  let spent = false
  const used = partUsed(adapter, context, { from, tokens: turn.tokens })
  const result = await agentTurn(
    environment,
    {
      ...{ adapter, args: invocation.args, settings: invocation.env, env: turn.env },
      ...{
        root,
        store,
        work,
        id: place?.id ?? '',
        home: place?.home ?? '',
        slug: undefined,
        marks: turn.marks,
        limit,
        reads: true,
        silence: silenceOf(root, store, adapter),
      },
    },
    (line) => {
      const { session } = told ? {} : adapter.headless.trace(line, seen)
      if (session) {
        told = session
        if (environment) keepSession(store, adapter.id, session, context.home)
        turn.conversation?.(session)
      }
      spent ||= used(told)
      return spent
    },
    (pid) => {
      const started = processStart(pid)
      turn.started?.({ at, pid, ...(started ? { process: started } : {}) })
    },
  )
  const to = Date.now()
  const trace = adapter.headless.trace(result.output, seen)
  const entries = await turnEntries(adapter, trace.session, context, { from, to })
  const refused = trace.commands.find((command) => command.refused)
  const error = result.unavailable?.message ?? trace.error ?? result.error
  const project = result.unavailable
    ? environmentProblem(environment)
    : error &&
      !spent &&
      !result.silent &&
      result.error !== 'client timed out' &&
      clientProblem(adapter, error, result.output)
  const problem =
    spent && !trace.message
      ? PART_USED
      : result.error === 'client timed out'
        ? `It reached its limit of ${duration(Math.round(limit / 1000))}.`
        : result.silent
          ? silentText(result.silent.seconds, trace.commands.at(-1)?.command)
          : error
            ? `Its client stopped: ${short(error)}`
            : refused && !trace.message
              ? `It ended after it asked for ${short(refused.command)}, which it cannot run.`
              : undefined
  return {
    at,
    seconds: Math.max(1, Math.ceil((to - from) / 1000)),
    tokens:
      entries && usedTokens(entries)
        ? outputTokens(entries)
        : // A client that could not work used nothing, and an unknown use would end the day.
          project
          ? 0
          : null,
    ...(trace.session ? { session: { client: adapter.id, id: trace.session } } : {}),
    ...(trace.message ? { message: trace.message } : {}),
    ...(trace.inspectedFile !== undefined ? { inspectedFile: trace.inspectedFile } : {}),
    interrupted: !spent && result.error === 'client interrupted',
    ...(result.silent ? { silent: true as const } : {}),
    ...(problem ? { problem } : {}),
    ...(project ? { project } : {}),
    ...(environment ? { environment: environment.location } : {}),
  }
}
