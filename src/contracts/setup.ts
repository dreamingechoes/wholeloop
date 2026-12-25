// What wl setup found, what it proposes, and what a trial in a disposable worktree proved (#483).
import {
  array,
  boolean,
  nullable,
  number,
  object,
  oneOf,
  optional,
  string,
  type Value,
} from './schema.js'

export const setupChoice = object({
  name: oneOf('client', 'approvals', 'models', 'links', 'recipes', 'format'),
  value: string,
  reason: string,
  /** Whether applying this value would change nothing, because it is already in effect. */
  set: boolean,
})
export const setupReport = object({
  /** Names what was found, so that applying can refuse once something else is there. */
  code: string,
  ready: array(object({ name: string, detail: string })),
  choices: array(setupChoice),
  blocked: array(object({ name: string, detail: string, next: string })),
  /** Files outside the repository that applying the proposal writes. */
  outside: array(string),
  applied: optional(
    object({
      client: optional(object({ id: string, dir: string, status: string })),
      settings: array(object({ key: string, value: string, file: string })),
      recipes: array(string),
      outside: array(string),
    }),
  ),
})

const step = {
  command: string,
  /** The binding of run.project that ran it, when it was not this machine. */
  location: optional(string),
  seconds: number,
  passed: boolean,
  /** The end of its output, only when it failed. */
  output: optional(array(string)),
  /** What was missing, when the command could not start. */
  couldNotRun: optional(string),
}
export const setupTrial = object({
  passed: boolean,
  base: string,
  commit: string,
  linked: array(string),
  setup: nullable(object(step)),
  checks: array(object({ name: string, ...step })),
  /** Ignored files of the checkout that the failure names and the worktree did not have. */
  missing: array(string),
  next: string,
})
export type SetupChoice = Value<typeof setupChoice>
export type SetupReport = Value<typeof setupReport>
export type SetupTrial = Value<typeof setupTrial>
