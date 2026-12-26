// What wl view --verify says about the page of a change (#686): one line for each thing that Git could
// tell, and what its checks give here when somebody runs them again.
import { array, boolean, nullable, number, object, oneOf, optional, string } from './schema.js'

export const proofCheckReport = object({
  slug: string,
  commit: string,
  /** Whether the page speaks of the files of this repository. Null when it cannot be known here. */
  speaks: nullable(boolean),
  /** Whether the text of the page says what its data says. Only the version that wrote it can tell. */
  text: oneOf('same', 'not compared'),
  /** The commit of the change against the files that were checked. */
  files: oneOf('same', 'different', 'not checked', 'not here'),
  /** What the default branch has of the change. */
  merged: object({
    state: oneOf('same files', 'same change', 'different', 'not there'),
    branch: string,
    commit: optional(string),
    /** What the branch had that the change did not, the newest first. */
    between: optional(object({ count: number, commits: array(string) })),
    /** The files that are not as they were checked. */
    paths: optional(array(string)),
  }),
  again: optional(
    object({
      passed: boolean,
      checks: array(
        object({
          name: string,
          said: oneOf('passed', 'failed', 'nothing'),
          now: oneOf('passed', 'failed', 'could not run'),
        }),
      ),
      criteria: array(
        object({
          text: string,
          said: string,
          now: oneOf('holds', 'does not hold', 'cannot be repeated here'),
          same: nullable(boolean),
          why: string,
        }),
      ),
    }),
  ),
  /** The same, in a sentence for each. */
  lines: array(object({ mark: oneOf('yes', 'no', 'unknown', 'note'), text: string })),
})
