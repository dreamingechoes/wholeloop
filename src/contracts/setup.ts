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
/** What nobody has decided and the repository does not say (#627). */
export const setupQuestion = object({
  /** The choice that takes the answer, as in <choice>=<value>. */
  name: oneOf('work', 'flow', 'client', 'tasks', 'recipes'),
  ask: string,
  options: array(
    object({
      value: string,
      label: string,
      recommended: optional(boolean),
      /** What the person has to say too, as in <value>.<name>=<text>. */
      needs: optional(array(object({ name: string, help: string }))),
    }),
  ),
  /** Whether the answer can be several options, joined by a comma. */
  several: optional(boolean),
  /** What can be answered that is not one of the options. */
  also: optional(string),
  /** Who does each kind of work, as in <name>=<client>:<model>. Without them, the first client does all. */
  parts: optional(array(object({ name: string, label: string, value: optional(string) }))),
})
/**
 * What the project does not say about itself, such as its checks (#639). It goes before the questions, and
 * apart from them because the names of those are already published. These names can grow, so a client asks
 * what comes. An answer that is not an option is taken as it is written.
 */
export const setupProjectQuestion = object({
  /** The choice that takes the answer, such as check, prepare or tests. */
  name: string,
  ask: string,
  options: array(
    object({
      value: string,
      label: string,
      /** The file of the project that says it. */
      from: optional(string),
      recommended: optional(boolean),
    }),
  ),
  several: optional(boolean),
})
/** A variable that a recipe reads and this environment does not have, by its name only. */
const missingVariable = object({ recipe: string, name: string, help: string })
const checksSet = optional(array(object({ name: string, command: string, file: string })))
/** What a set of answers would write, before it is written. */
export const setupPlan = object({
  checks: checksSet,
  settings: array(object({ key: string, value: string, file: string })),
  recipes: array(string),
  variables: optional(array(missingVariable)),
  /** The grant to work alone, in the words that the person reads before giving it. */
  policy: optional(array(string)),
  outside: array(string),
})
export const setupReport = object({
  /** Names what was found, so that applying can refuse once something else is there. */
  code: string,
  ready: array(object({ name: string, detail: string })),
  choices: array(setupChoice),
  blocked: array(object({ name: string, detail: string, next: string })),
  /** Files outside the repository that applying the proposal writes. */
  outside: array(string),
  project: optional(array(setupProjectQuestion)),
  questions: optional(array(setupQuestion)),
  /** Only for --preview, with the answers that were given. */
  preview: optional(setupPlan),
  applied: optional(
    object({
      client: optional(object({ id: string, dir: string, status: string })),
      clients: optional(array(object({ id: string, dir: string, status: string }))),
      checks: checksSet,
      settings: array(object({ key: string, value: string, file: string })),
      recipes: array(string),
      variables: optional(array(missingVariable)),
      /** What each recipe read once it was applied. Null when it could not. */
      readings: optional(
        array(object({ recipe: string, what: oneOf('tasks', 'errors'), found: nullable(number) })),
      ),
      policy: optional(string),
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
  /** The tests that wl could name in what the checks printed or wrote (#640). */
  tests: optional(
    object({
      read: number,
      from: optional(oneOf('report', 'format', 'known')),
      problem: optional(string),
      /** Some of what the checks printed, when it names no test. */
      lines: optional(array(string)),
    }),
  ),
  next: string,
})
export type SetupChoice = Value<typeof setupChoice>
export type SetupQuestion = Value<typeof setupQuestion>
export type SetupProjectQuestion = Value<typeof setupProjectQuestion>
export type SetupPlan = Value<typeof setupPlan>
export type SetupReport = Value<typeof setupReport>
export type SetupTrial = Value<typeof setupTrial>
