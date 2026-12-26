// What the person reads before approving a plan. The check of the plan and a run that stops for the
// approval show the same.
import { array, nullable, object, optional, string } from './schema.js'
import { reservedPlan, strings, taskDifficulty } from './shared.js'

/** The level of a task and what a headless build of it would run with. */
const plannedDifficulty = object({
  ...taskDifficulty.properties,
  why: optional(string),
  initiative: optional(string),
  slug: optional(string),
  client: string,
  model: nullable(string),
})
export const approvePlan = object({
  file: string,
  goal: string,
  criteria: strings,
  assumptions: strings,
  questions: strings,
  baselines: optional(strings),
  targets: optional(strings),
  /** Metrics bound to a tool that is not in the settings of the client. */
  unconnected: optional(strings),
  /** Each part of the initiative with its metrics and its flag. */
  scopes: optional(strings),
  /** One for a change, or one for each slice that has a level. */
  difficulty: optional(array(plannedDifficulty)),
  reserved: optional(reservedPlan),
})
