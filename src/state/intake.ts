// What the factory found out about the project before it took a task (#549). It outlives a watch, so the
// next one does not check the same base again. The watch and wl factory start write it, at times of
// their own, so each part is written over what is there.

import type { Value } from '../contracts/schema.js'
import { array, boolean, object, optional, string } from '../contracts/schema.js'
import { baselineCheck } from '../contracts/shared.js'
import { matches } from '../contracts/validate.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

const checkedBase = object({
  commit: string,
  tree: string,
  /** The checks and where they run. With others, the result says nothing. */
  how: string,
  passed: boolean,
  at: string,
  checks: array(baselineCheck),
  variables: optional(array(string)),
  /** The command that failed. */
  failing: optional(string),
  /** The variables that it may miss, when it passes with all of them (#608). */
  leftOut: optional(string),
  /** What that command misses, when it could not start. */
  couldNotRun: optional(string),
})
const intake = object({
  base: optional(checkedBase),
  /** When the person said that the factory goes on, so what stopped before no longer counts. */
  after: optional(string),
})
export type CheckedBase = Value<typeof checkedBase>
type Intake = Value<typeof intake>

/**
 * What the factory last found out about the project. Empty when nothing is known, so that the
 * caller looks again.
 */
export function readIntake(store: string, root: string): Intake {
  const record = readRepositoryState(store, 'intake', root)
  return matches(intake, record) ? (record as Intake) : {}
}

/** Write some of it and leave the rest as it is. */
export const saveIntake = (store: string, root: string, part: Intake) =>
  writeRepositoryState(store, 'intake', root, { ...readIntake(store, root), ...part })
