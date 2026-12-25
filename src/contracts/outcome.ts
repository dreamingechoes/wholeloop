// A change that wl did not build (#591): what is known about it, and nothing that nobody recorded.
import { array, boolean, literal, number, object, optional, string, type Value } from './schema.js'

export const outsideChange = object({
  /** The merge, as the code host or the default branch has it. */
  commit: string,
  at: string,
  title: string,
  /** The change request it came from. A commit of the default branch can have none. */
  url: optional(string),
})
export const branchCheck = object({ name: string, passed: boolean, seconds: number })
export const outside = object({
  /** A branch that somebody wrote, with the checks that passed on its commit (#592). */
  branch: optional(object({ name: string, checks: array(branchCheck) })),
  /** What it was meant to achieve. Absent while only its release notes were written. */
  purpose: optional(string),
  change: optional(outsideChange),
  /** With no change to name, the day that the person gave. */
  since: optional(string),
  rollout: optional(literal(true)),
  /** The content of outcome.md that the person agreed to measure. */
  hash: optional(string),
})
export type Outside = Value<typeof outside>
export type OutsideChange = Value<typeof outsideChange>
