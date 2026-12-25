// One turn that can only read and record, as the review of a change needs for each question. What it
// spent is measured here, so that nobody has to believe what the client says about itself.
import { homedir } from 'node:os'
import { duration } from '../cost/command.js'
import type { AdapterContext, ClientAdapter, TurnTool } from '../install/adapter.js'
import { runTurn } from '../shared/headless.js'
import { type ProcessRecord, processStart } from '../shared/processes.js'
import type { ClientSession } from '../state/events.js'
import { turnVariables, withoutSessions } from './guard.js'
import { clientProblem, type ProjectProblem } from './project-problem.js'
import { turnEntries, usedTokens } from './turn-usage.js'

export interface ReaderTurn {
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
  started?(leader: ProcessRecord): void
  conversation?(session: string): void
}

export interface Read {
  at: string
  seconds: number
  tokens: number | null
  session?: ClientSession
  /** wl was asked to stop, so nothing that follows from this turn should start. */
  interrupted: boolean
  /** Why the turn may have ended early. The records say whether it did its work. */
  problem?: string
  /** That no other turn of this client would have worked either. */
  project?: ProjectProblem
}

const short = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300)

export async function readOnlyTurn(turn: ReaderTurn): Promise<Read> {
  const { adapter, model, work, root, store, limit } = turn
  const env = withoutSessions(turn.env)
  const context: AdapterContext = { home: env.HOME || homedir(), env, root, cwd: work }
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
  let told: string | undefined
  const result = await runTurn(
    adapter.id,
    invocation.args,
    work,
    { ...turnVariables(turn.env, adapter), ...invocation.env, ...turn.marks },
    limit,
    (line) => {
      const { session } = told ? {} : adapter.headless.trace(line, seen)
      if (session) {
        told = session
        turn.conversation?.(session)
      }
      return false
    },
    (pid) => {
      const started = processStart(pid)
      turn.started?.({ pid, ...(started ? { process: started } : {}) })
    },
  )
  const to = Date.now()
  const trace = adapter.headless.trace(result.output, seen)
  const entries = await turnEntries(adapter, trace.session, context, { from, to })
  const refused = trace.commands.find((command) => command.refused)
  const error = trace.error ?? result.error
  const project =
    error && result.error !== 'client timed out' && clientProblem(adapter, error, result.output)
  const problem =
    result.error === 'client timed out'
      ? `It reached its limit of ${duration(Math.round(limit / 1000))}.`
      : error
        ? `Its client stopped: ${short(error)}`
        : refused
          ? `It ended after it asked for ${short(refused.command)}, which it cannot run.`
          : undefined
  return {
    at: new Date(from).toISOString(),
    seconds: Math.max(1, Math.ceil((to - from) / 1000)),
    tokens:
      entries && usedTokens(entries)
        ? entries.reduce((sum, { usage }) => sum + (usage?.output ?? 0), 0)
        : // A client that could not work used nothing, and an unknown use would end the day.
          project
          ? 0
          : null,
    ...(trace.session ? { session: { client: adapter.id, id: trace.session } } : {}),
    interrupted: result.error === 'client interrupted',
    ...(problem ? { problem } : {}),
    ...(project ? { project } : {}),
  }
}
