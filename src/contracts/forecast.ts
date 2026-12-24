// What a step cost and what steps like it usually cost (#512).
import { nullable, number, object, oneOf, optional, string } from './schema.js'
import { difficultyLevel } from './shared.js'

const steps = oneOf('discover', 'plan', 'build')
/** Most of the earlier steps are between both. */
export const forecastRange = object({ from: number, to: number })
/** A step as the client's own records measured it, when it ended. */
export const stepCost = object({
  client: string,
  model: string,
  seconds: number,
  tokens: number,
})
const kept = {
  step: steps,
  client: string,
  /** Null for the model that the client uses when nobody names one. */
  model: nullable(string),
  level: optional(difficultyLevel),
  seconds: forecastRange,
  /** Output tokens. */
  tokens: forecastRange,
  /** How many earlier steps it comes from. */
  steps: number,
  /** The repository when it has enough steps, and otherwise every repository of the person. */
  scope: oneOf('repository', 'person'),
}
export const keptForecast = object(kept)
/** A forecast made before a step, next to what the step then cost. */
export const forecastResult = object({
  ...kept,
  /** Null until the step ends, or when a part of it is unknown. */
  result: nullable(object({ seconds: number, tokens: number })),
})
export const policyEnough = object({
  /** Null when too few items ended. */
  items: nullable(number),
  like: number,
  scope: oneOf('repository', 'person'),
})
