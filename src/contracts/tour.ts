// What wl tour did, step by step (#622), for a program that shows it in another place.
import type { Value } from './schema.js'
import { array, boolean, number, object, oneOf, optional, string } from './schema.js'

export const tourStep = object({
  name: oneOf('spec', 'refused', 'built', 'reviewed', 'draft', 'result'),
  lines: array(string),
})
export type TourStep = Value<typeof tourStep>

export const tourReport = object({
  /** False when the person did not approve the spec, and then nothing was built. */
  finished: boolean,
  /** Nobody was asked, and a policy of the tour decided what a policy can. */
  alone: boolean,
  steps: array(tourStep),
  seconds: number,
  /** Where the project and its records are, when they were kept. */
  folder: optional(string),
})
