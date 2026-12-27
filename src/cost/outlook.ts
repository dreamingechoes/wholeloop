// Reads the records for the forecast of a step that starts, and keeps it with the run (#512).

import { homedir } from 'node:os'
import { sessionEntries } from '../agent/records.js'
import { detectSession } from '../agent/session.js'
import type { RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { type Asked, type Forecast, type Outlook, outlook, rangeText } from './forecast.js'
import { readSamples, samplesOf } from './samples.js'

/** The client and the model of the conversation that wl runs in, as its record names them. */
function sessionModel(env: NodeJS.ProcessEnv, root: string) {
  const session = detectSession(env)
  if (!session) return { reason: 'wl does not run inside a client here' }
  const context = { home: env.HOME || homedir(), env, root }
  const model = sessionEntries(session.client, session.id, context)
    ?.filter((entry) => entry.model && !entry.subagent)
    .at(-1)?.model
  return model
    ? { client: session.client, model }
    : { reason: 'the records of this client do not say its model' }
}

/** What a step usually costs. The forecast is kept, so wl cost can show it next to the result. */
export function lookAhead(store: string, run: Pick<RunState, 'id' | 'repo'>, asked: Asked) {
  const seen = outlook(readSamples(store).steps, asked)
  if (seen.forecast)
    appendEvent(store, run.id, run.repo, { type: 'step.forecast', forecast: seen.forecast })
  return seen
}

/**
 * What a step usually costs, for one that the person's own session is about to take. The forecast
 * is kept, so wl cost can show it next to the result.
 */
export function lookAheadHere(
  env: NodeJS.ProcessEnv,
  store: string,
  run: Pick<RunState, 'id' | 'repo'>,
  asked: Pick<Asked, 'step' | 'level'>,
): Outlook {
  const choice = sessionModel(env, run.repo)
  return 'reason' in choice
    ? { forecast: null, reason: choice.reason as string }
    : lookAhead(store, run, { ...asked, ...choice, repo: run.repo })
}

/** Each forecast of a run next to what that step then cost, when all of it is known. */
export function forecastResults(events: readonly RunEvent[]) {
  const samples = samplesOf(events, '')
  const kept = new Map<Forecast['step'], Forecast>()
  for (const event of events)
    if (event.type === 'step.forecast') kept.set(event.forecast.step, event.forecast)
  return [...kept.values()].map((forecast) => {
    const own = samples.find(
      ({ step, client, model }) =>
        step === forecast.step && client === forecast.client && model === forecast.model,
    )
    return { ...forecast, result: own ? { seconds: own.seconds, tokens: own.tokens } : null }
  })
}

type Result = ReturnType<typeof forecastResults>[number]
const NAME = { discover: 'research', plan: 'plan', build: 'build' } as const

/**
 * Each forecast next to what the step really took, so that a person can see whether to trust them.
 */
export function forecastLines(
  results: readonly Result[],
  time: (seconds: number) => string,
  count: (tokens: number) => string,
): string[] {
  const inside = (value: number, { from, to }: { from: number; to: number }) =>
    value >= from && value <= to
  return results.map(({ result, ...forecast }) => {
    const said = `Forecast of the ${NAME[forecast.step]}: ${rangeText(forecast)}, from ${forecast.steps} earlier ones`
    if (!result) return `${said}. What it cost is not known yet.`
    const held = inside(result.seconds, forecast.seconds) && inside(result.tokens, forecast.tokens)
    return `${said}. It took ${time(result.seconds)} and ${count(result.tokens)}, ${held ? 'inside' : 'outside'} the range.`
  })
}
