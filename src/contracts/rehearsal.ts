// What a trial of a policy did in an invented project, and what it found (#688).
import { LATER_POINTS, POLICY_POINTS } from './policy.js'
import type { Value } from './schema.js'
import { array, boolean, number, object, oneOf, optional, string } from './schema.js'
import { strings } from './shared.js'

export const rehearsedPoint = oneOf(...POLICY_POINTS, ...LATER_POINTS)
export const rehearsedSituation = object({
  id: string,
  title: string,
  /** The points of the grant that act in it, and the ones that have to stop. */
  goes: array(rehearsedPoint),
  stops: array(rehearsedPoint),
  /** Judged by what the invented services received. */
  passed: boolean,
  /** What it says when everything is as it should. */
  expected: string,
  happened: string,
  /** What to leave out of the grant until this is corrected. */
  leave: optional(rehearsedPoint),
  seconds: number,
})
export type RehearsedSituation = Value<typeof rehearsedSituation>

export const rehearsedRead = object({
  point: string,
  answered: boolean,
  /** What came back, without the text of the service when it failed. */
  detail: string,
})
export const rehearsal = object({
  at: string,
  version: string,
  /** What was tried, so that a change of any of the three says that this is from before. */
  grant: string,
  settings: string,
  passed: boolean,
  situations: array(rehearsedSituation),
  /** The commands of the person that only read, when they said yes. */
  reads: optional(array(rehearsedRead)),
  /** The ones that change something, as they would run. None of them ran. */
  changes: optional(array(object({ point: string, command: string }))),
  /** The parts of the grant that no invented project has. */
  untried: optional(strings),
  seconds: number,
})
export type Rehearsal = Value<typeof rehearsal>
/** What a grant shows of its last trial. */
export const rehearsalStanding = object({
  at: string,
  passed: boolean,
  as: number,
  of: number,
  /** What changed since then. Empty when it still counts. */
  changed: array(oneOf('grant', 'settings', 'version')),
})
