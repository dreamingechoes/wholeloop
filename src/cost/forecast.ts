// What a step usually costs, from the steps that already ended (#512). Pure: it never asks a model, and
// it gives no number until there are enough steps like the one that starts.
import type { forecastRange, keptForecast } from '../contracts/forecast.js'
import type { Value } from '../contracts/schema.js'
import type { Level } from '../plan/difficulty.js'
import { type Choice, choiceName } from '../run/choice.js'

/** Fewer steps than this say more about each task than about the next one. */
export const ENOUGH = 5
/** Older steps say how a repository was, and not how it is. */
const LATEST = 50
/** Three times the usual distance from the middle, and never less than three times its value. */
const FAR = 3 * 1.4826
const APART = Math.log(3)

export type Forecast = Value<typeof keptForecast>
type Range = Value<typeof forecastRange>
type ForecastStep = Forecast['step']

/** A step that ended, with everything that it spent. */
export interface Sample extends Choice {
  step: ForecastStep
  run: string
  repo: string
  level?: Level
  seconds: number
  tokens: number
  at: string
}

export interface Asked extends Choice {
  step: ForecastStep
  repo: string
  level?: Level
}

/** What there is to say about a step: a forecast, or how many steps there are and why it is not enough. */
export type Outlook =
  | { forecast: Forecast }
  | { forecast: null; asked: Asked; steps: number }
  | { forecast: null; reason: string }

const middle = (sorted: readonly number[]) => {
  const at = Math.floor(sorted.length / 2)
  const upper = sorted[at] ?? 0
  return sorted.length % 2 ? upper : (upper + (sorted[at - 1] ?? 0)) / 2
}
const ascending = (values: readonly number[]) => [...values].sort((a, b) => a - b)
const median = (values: readonly number[]) => middle(ascending(values))

/**
 * A range that holds most of the values. What a step costs has a long tail, so the distance is
 * measured between logarithms: one build that never ended is left out, and does not move the rest.
 */
export function usual(values: readonly number[]): Range {
  const logs = ascending(values.map((value) => Math.log(Math.max(1, value))))
  const centre = middle(logs)
  const spread = middle(ascending(logs.map((value) => Math.abs(value - centre))))
  const near = logs.filter((value) => Math.abs(value - centre) <= Math.max(APART, FAR * spread))
  const cut = Math.floor(near.length / 20)
  const at = (index: number) => Math.round(Math.exp(near[index] ?? centre))
  return { from: at(cut), to: at(near.length - 1 - cut) }
}

/** The steps in this repository when there are enough, and otherwise those in all of them. */
export function alike<T extends { repo: string; at: string }>(all: readonly T[], repo: string) {
  const latest = (items: readonly T[]) =>
    [...items].sort((a, b) => b.at.localeCompare(a.at)).slice(0, LATEST)
  const here = latest(all.filter((item) => item.repo === repo))
  return here.length >= ENOUGH
    ? { items: here, scope: 'repository' as const }
    : { items: latest(all), scope: 'person' as const }
}

/**
 * What the steps like this one took, or how many are missing before that can be said. Another
 * client, model or level is not like this one.
 */
export function outlook(samples: readonly Sample[], asked: Asked): Outlook {
  const same = samples.filter(
    ({ step, client, model, level }) =>
      step === asked.step &&
      client === asked.client &&
      model === asked.model &&
      level === asked.level,
  )
  const { items, scope } = alike(same, asked.repo)
  if (items.length < ENOUGH) return { forecast: null, asked, steps: items.length }
  return {
    forecast: {
      step: asked.step,
      client: asked.client,
      model: asked.model,
      ...(asked.level ? { level: asked.level } : {}),
      seconds: usual(items.map(({ seconds }) => seconds)),
      tokens: usual(items.map(({ tokens }) => tokens)),
      steps: items.length,
      scope,
    },
  }
}

const NAMES = {
  discover: ['research', 'researches'],
  plan: ['plan', 'plans'],
  build: ['build', 'builds'],
} as const

/** 14 builds of normal difficulty with example/large */
const compared = (steps: number, { step, level, ...choice }: Omit<Asked, 'repo'>) =>
  `${steps || 'no'} ${NAMES[step][steps === 1 ? 0 : 1]}${level ? ` of ${level} difficulty` : ''} with ${choice.model ? choiceName(choice) : `${choice.client} and its default model`}`

const between = (from: number | string, to: number | string, unit: string) =>
  from === to ? `about ${from} ${unit}` : `${from} to ${to} ${unit}`

/** Rounded outwards, because the exact figures would look more certain than they are. */
function timeRange({ from, to }: Range): string {
  if (to <= 100)
    return between(Math.floor(from / 10) * 10 || 1, Math.ceil(to / 10) * 10 || 1, 'seconds')
  const [unit, size] = to <= 100 * 60 ? ['minute', 60] : ['hour', 3600]
  const [low, high] = [Math.floor(from / size), Math.ceil(to / size)]
  return low ? between(low, high, `${unit}s`) : `up to ${high} ${unit}${high === 1 ? '' : 's'}`
}

function tokenRange({ from, to }: Range): string {
  const unit = 'output tokens'
  if (to < 1000) return between(Math.floor(from / 100) * 100 || 1, Math.ceil(to / 100) * 100, unit)
  const [low, high] = [Math.floor(from / 1000), Math.ceil(to / 1000)]
  return low ? between(`${low}k`, `${high}k`, unit) : `up to ${high}k ${unit}`
}

/** The range of a forecast in words. */
export const rangeText = ({ seconds, tokens }: Pick<Forecast, 'seconds' | 'tokens'>) =>
  `${timeRange(seconds)} and ${tokenRange(tokens)}`

/** The forecast as one line. When there is none it says why. */
export function outlookLine(seen: Outlook): string {
  if (seen.forecast) {
    const { forecast } = seen
    return `Usually: ${rangeText(forecast)} (${compared(forecast.steps, forecast)}${forecast.scope === 'person' ? ', in all your repositories' : ''})`
  }
  if ('reason' in seen) return `Usually: unknown, because ${seen.reason}`
  return `Usually: not enough to compare yet (${compared(seen.steps, seen.asked)}, and it takes ${ENOUGH})`
}

/** What is left for a run, and whether the run or the day sets it. */
interface Left {
  tokens: { run: number; day: number }
  seconds: { run: number; day: number }
}

/** Says that a step may not fit. It never stops it, because the limits do that at the right moment. */
export function tightLine({ seconds, tokens }: Forecast, left: Left): string | null {
  const short = (range: Range, { run, day }: { run: number; day: number }) =>
    range.to > Math.min(run, day)
      ? { of: run <= day ? 'run' : 'day', left: Math.min(run, day) }
      : null
  const [overTokens, overTime] = [short(tokens, left.tokens), short(seconds, left.seconds)]
  if (!overTokens && !overTime) return null
  const parts = [
    ...(overTokens ? [`the ${overTokens.of} has ${overTokens.left} output tokens left`] : []),
    ...(overTime ? [`the ${overTime.of} has ${overTime.left}s left`] : []),
  ]
  const options = [
    ...(overTokens ? ['--tokens <run,day>'] : []),
    ...(overTime ? ['--hours <run,day>'] : []),
  ]
  return `It may not fit, because ${parts.join(' and ')}. It starts anyway. See wl policy show, or grant more with wl policy grant ${options.join(' ')}.`
}

/** An item of an unattended run that reached its end. */
export interface Item {
  repo: string
  at: string
  seconds: number
  tokens: number
}

interface Allowance {
  runs: number
  tokens: { run: number; day: number }
  seconds: { run: number; day: number }
}

/** How many items a day a grant is enough for, judged by what a middle one cost. */
export function enoughFor(all: readonly Item[], repo: string, policy: Allowance) {
  const { items, scope } = alike(all, repo)
  if (items.length < ENOUGH) return { items: null, like: items.length, scope }
  const tokens = median(items.map((item) => item.tokens)) || 1
  const seconds = median(items.map((item) => item.seconds)) || 1
  return {
    items:
      tokens > policy.tokens.run || seconds > policy.seconds.run
        ? 0
        : Math.min(
            policy.runs,
            Math.floor(policy.tokens.day / tokens),
            Math.floor(policy.seconds.day / seconds),
          ),
    like: items.length,
    scope,
  }
}

/** How many items a day a budget is for, as a person reads it before they grant it. */
export function enoughLine({ items, like, scope }: ReturnType<typeof enoughFor>): string {
  const last = `the last ${like}${scope === 'person' ? ' in all your repositories' : ''}`
  if (items === null)
    return `Not enough to say how many items a day this is for: ${like} ended, and it takes ${ENOUGH}.`
  if (!items) return `Not enough for an item like ${last}.`
  return `Enough for about ${items} ${items === 1 ? 'item' : 'items'} a day like ${last}.`
}
