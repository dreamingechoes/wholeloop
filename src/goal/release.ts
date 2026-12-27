// Reads the numbers of a goal that means something only once people use the change (#604). It asks each
// channel once, over the same length of time that a checkpoint has.

import { readConfig } from '../check/config.js'
import { settingValues } from '../check/settings.js'
import { unconnectedMetrics } from '../integrations/connected.js'
import { toolKey } from '../integrations/read-tool.js'
import { DAY_MS } from '../learn/checkpoints.js'
import type { ReadingOptions } from '../metrics/read.js'
import { observe } from '../metrics/read.js'
import { meetsTarget, metricValue } from '../metrics/value.js'
import { checkpointDays } from '../plan/checkpoint-days.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { MetricDefinition, RunEvent } from '../state/events.js'
import type { GoalNumber, GoalReading, GoalState, GoalTerms } from '../state/goals.js'
import { type Baseline, baselineFor } from './measure.js'

/** What a person or a tool said counts for a day, so that several numbers can come one by one. */
const KEPT_MS = DAY_MS

/** The days that a first checkpoint of this repository covers. */
function windowDays(root: string): number {
  const value = settingValues(readConfig(root)).find(({ key }) => key === 'checkpoints')?.value
  return checkpointDays(String(value ?? 'none'))?.[0] ?? 7
}

interface ReleaseReading {
  root: string
  store: string
  env: NodeJS.ProcessEnv
  goal: GoalState
  hash: string
  history: RunEvent[]
  baseline: Baseline
  now: number
  declared?: { metric: string; value: string }
}

async function numberFrom(
  definition: MetricDefinition,
  { root, store, env, goal, hash, history, baseline, now, declared }: ReleaseReading,
): Promise<GoalNumber> {
  const { metric, target, binding } = definition
  const given = declared?.metric === metric ? declared : undefined
  if (given && binding.channel === 'command')
    throw new CliError(
      `${metric} is read by a command.`,
      EXIT.refused,
      `run wl goal check ${goal.slug} without --value, which reads it.`,
    )
  const { checked } = goal
  const kept =
    !given &&
    binding.channel !== 'command' &&
    checked?.hash === hash &&
    now - Date.parse(checked.reading.at) < KEPT_MS
      ? [checked.reading.measure, ...checked.reading.guardrails].find(
          (known) => known.metric === metric && known.state === 'value',
        )
      : undefined
  if (kept) return kept
  const options: ReadingOptions = {
    when: 'current',
    ...{ cwd: root, io: { env } },
    window: {
      start: new Date(now - windowDays(root) * DAY_MS).toISOString(),
      end: new Date(now).toISOString(),
    },
    ...(given ? { declaration: given } : {}),
  }
  // Every recorded check begins another question, so an old answer of the tool is not taken for new.
  const asked = history.filter(({ type }) => type === 'goal.checked').length
  const key =
    binding.channel === 'client-tool' ? toolKey(binding, JSON.stringify(['goal', hash, asked])) : ''
  let read: Awaited<ReturnType<typeof observe>>
  try {
    read = await observe(definition, options, { root, store, run: goal }, history, key)
  } catch (error) {
    const [why] = unconnectedMetrics([definition], env, root)
    if (!(error instanceof CliError) || !why) throw error
    throw new CliError(`${error.message}\n${why}`, error.code, error.next)
  }
  const { value, unit, state, channel, evidence, detail } = read
  const current = { value, ...(unit ? { unit } : {}) }
  return {
    ...{ metric, target, ...current, state, channel, evidence },
    ...(detail ? { detail } : {}),
    ...('call' in read && read.call ? { call: read.call } : {}),
    met: meetsTarget(current, baselineFor(baseline, metric) ?? current, target),
  }
}

/** Read every number of the goal, or take the one that the person says. It records nothing. */
export async function readRelease(
  { measure, guardrails }: GoalTerms,
  reading: ReleaseReading,
): Promise<GoalReading> {
  const { declared, now } = reading
  const known = [measure, ...guardrails]
  if (declared && !known.some(({ metric }) => metric === declared.metric))
    throw new CliError(
      `The goal has no metric named ${declared.metric}.`,
      EXIT.refused,
      `use ${known.map(({ metric }) => metric).join(' or ')}.`,
    )
  if (declared && !metricValue(declared.value))
    throw new CliError(
      `${declared.value} is not a number.`,
      EXIT.usage,
      'give the number after --value, with its unit when it has one, such as "38%".',
    )
  const numbers: GoalNumber[] = []
  for (const definition of known) numbers.push(await numberFrom(definition, reading))
  const [first, ...rest] = numbers
  if (!first) throw new Error('A goal always has a measure.')
  return { at: new Date(now).toISOString(), measure: first, guardrails: rest }
}
