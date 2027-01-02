// Angle and acceptance readers share the turn boundary. Questions and the meaning of an answer
// belong to the caller, including whether the answer is a record or just a final message.
import { homedir } from 'node:os'
import { sessionEntries } from '../agent/records.js'
import { endLeftovers } from '../agent/turn.js'
import type { angleTurn } from '../contracts/review.js'
import type { Value } from '../contracts/schema.js'
import { outputTokens } from '../cost/steps.js'
import type { Choice } from '../run/choice.js'
import { clientAdapter } from '../run/clients.js'
import { ANGLE, CHECK, RESERVE, STEP, withoutSessions } from '../run/guard.js'
import type { Read } from '../run/reader.js'
import { readOnlyTurn } from '../run/reader.js'
import { patience } from '../shared/clock.js'
import { CliError, EXIT } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import { stopGroup } from '../shared/processes.js'
import type { AngleReview } from './score.js'
export type AngleTurn = Value<typeof angleTurn>

export const INTERRUPTED = 'The review was interrupted.'
/** One turn reads one change. What it did not record by then counts as no answer. */
const LIMIT_MS = 10 * 60 * 1000
/** A model that ends without an answer usually gives one the second time. A third costs more than it finds. */
export const TRIES = 2

/** The clock of one reader, also on a second look. */
export const readerLimit = (env: NodeJS.ProcessEnv) =>
  patience(env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS)

type Place = { root: string; store: string; id: string }
type Working = NonNullable<AngleReview['working']>

/** Stops a surviving process before reuse and recovers only usage recorded since it started. */
export async function recoverReader(
  { root, store, id }: Place,
  envOfRun: NodeJS.ProcessEnv,
  wanted: Choice,
  working: Working,
): Promise<AngleTurn> {
  if (!(await stopGroup(working)))
    throw new CliError(
      `The client of an interrupted review may still be running (process ${working.pid}).`,
      EXIT.refused,
      'make sure that it has ended, then run the review again.',
    )
  await endLeftovers(root, store, id, envOfRun)
  const from = Date.parse(working.at)
  const env = withoutSessions(envOfRun)
  const choice = working.using ?? wanted
  const entries = working.session
    ? sessionEntries(choice.client, working.session, {
        home: env.HOME || homedir(),
        env,
        root,
      })
    : null
  const used = entries?.filter(({ usage, at }) => usage && Date.parse(at) >= from)
  const last = Math.max(from, ...(used ?? []).map(({ at }) => Date.parse(at)))
  return {
    ...(working.refutes ? { refutes: true as const } : {}),
    ...(working.using ? { insteadOf: wanted } : {}),
    client: choice.client,
    model: choice.model,
    at: working.at,
    seconds: Math.max(1, Math.ceil((last - from) / 1000)),
    tokens: used?.length ? outputTokens(used) : null,
    ...(working.session ? { session: { client: choice.client, id: working.session } } : {}),
    problem: INTERRUPTED,
  }
}

/** A fresh conversation. Only angle readers need permission to submit findings through the CLI. */
export function startReader({
  root,
  store,
  id,
  env,
  work,
  choice,
  name,
  usage,
  prompt,
  limit,
  tokens,
  angle,
  started,
  conversation,
}: Place & {
  env: NodeJS.ProcessEnv
  work: string
  choice: Choice
  name: string
  usage: string
  prompt: string
  limit: number
  /** The output tokens that it can use. */
  tokens?: number | undefined
  angle?: string
  started: NonNullable<Parameters<typeof readOnlyTurn>[0]['started']>
  conversation: (id: string) => void
}) {
  return readOnlyTurn({
    adapter: clientAdapter(choice.client, usage),
    model: choice.model,
    prompt,
    work,
    root,
    store,
    env,
    place: { id, home: `${id}-${name}` },
    marks: { [HEADLESS]: id, [STEP]: angle ? ANGLE : RESERVE, [CHECK]: angle ?? name },
    limit,
    tokens,
    started,
    conversation,
  })
}

/** Only turns with an answer accepted by the caller count, even if the client exited successfully. */
export function recordedTurn(
  choice: Choice,
  read: Read,
  ok: boolean,
  changed = false,
  refutes = false,
): AngleTurn {
  return {
    ...(refutes ? { refutes: true as const } : {}),
    client: choice.client,
    model: choice.model,
    at: read.at,
    seconds: read.seconds,
    tokens: read.tokens,
    ...(read.session ? { session: read.session } : {}),
    ...(read.environment ? { environment: read.environment } : {}),
    ...(ok
      ? {}
      : {
          problem: read.interrupted
            ? INTERRUPTED
            : changed
              ? 'A file of the checkout changed while it was read.'
              : (read.problem ?? 'It ended without recording its answer.'),
          ...(read.project && !changed ? { project: read.project } : {}),
        }),
  }
}
