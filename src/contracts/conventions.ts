// How a kind of project is checked, as data that anybody can write (#641). A list of tools in the code would
// make each new one wait for a version of wl.
import { array, boolean, object, optional, record, string, type Value } from './schema.js'

/** Names at the root of the project. A star stands for any text, as in *.csproj. */
const files = array(string)
const list = {
  /** A key of a JSON file that has the names, such as scripts. */
  key: optional(string),
  /** Or a regular expression for a line, whose first group is the name. */
  pattern: optional(string),
}
export const conventionSchema = object({
  title: string,
  detect: object({
    files,
    /** A regular expression that one of them has to match. */ has: optional(string),
  }),
  /** A task runner is what its developers use, so its checks go before the ones of a language. */
  runner: optional(boolean),
  /** What starts the tools, by the file that says it, for {launcher} in the commands. */
  launcher: optional(object({ default: optional(string), files: record(string) })),
  /** What can be run by its name, read in the file that was detected. */
  targets: optional(
    object({ ...list, /** What a target that proves nothing has. */ not: optional(string) }),
  ),
  /** How one of them is run, with {name}. */
  run: optional(string),
  /** The targets that already include all the others, the best first. */
  everything: optional(array(string)),
  /** The first entry of each name that applies is the check. */
  checks: array(
    object({
      name: string,
      targets: optional(array(string)),
      command: optional(string),
      when: optional(array(object({ files, has: optional(string) }))),
    }),
  ),
  /** The targets that format the files. */
  format: optional(array(string)),
  /** What installs exactly what a file pins, in a new copy of the project. */
  prepare: optional(array(object({ file: string, command: string }))),
  /** Which files are tests, next to the usual names. */
  tests: optional(array(string)),
  /** How a test appears in the output, as in the setting test-format. */
  lines: optional(string),
  /** Where the checks write a report in the JUnit format. */
  report: optional(array(string)),
  /** The packages of a workspace, used when the root has no check of its own. */
  members: optional(array(object({ file: string, ...list }))),
})
export type ConventionFile = Value<typeof conventionSchema>

export const conventionSource = object({
  name: string,
  source: string,
  file: optional(string),
  loaded: boolean,
  valid: boolean,
})
export type ConventionSource = Value<typeof conventionSource>
