// Config and doctor expose the same portable binding and proposal shapes (#309).
import { array, boolean, object, oneOf, optional, record, string } from './schema.js'

export const toolReading = object({
  args: string,
  value: string,
  /** What the tool calls each field of an error. */
  fields: optional(record(string)),
})
export const clientToolBinding = object({
  point: string,
  channel: oneOf('client-tool'),
  source: string,
  tool: toolReading,
})
export const integrationBinding = object({
  point: string,
  channel: oneOf('command', 'person', 'client-tool', 'repository-skill', 'none'),
  source: string,
  tool: optional(toolReading),
  value: optional(string),
  change: optional(string),
  recipe: optional(string),
  /** What a place of research.<name> is for. */
  about: optional(string),
  /** The command of tasks.comment looks for its key, so running it again leaves one comment (#689). */
  repeatable: optional(boolean),
})
export const recipeProposal = object({
  recipe: string,
  evidence: array(string),
  unbound: array(string),
  command: string,
  note: optional(string),
  /** The variables that it reads and this environment does not have. */
  missing: optional(array(string)),
})

export const recipeSchema = object({
  /** What the person should know before applying it, in one line. */
  note: optional(string),
  /** What the person has to give when they apply it, with what each value is. */
  values: optional(record(string)),
  /** What each of those values is when the person gives none. One without it has to be given. */
  defaults: optional(record(string)),
  /** The variables of the environment that its commands read, with what each one is. Never a value. */
  variables: optional(record(string)),
  bindings: record(
    object({
      channel: oneOf('command', 'person', 'client-tool', 'tool', 'repository-skill', 'none'),
      source: optional(string),
      tool: optional(toolReading),
      value: optional(string),
      change: optional(string),
      about: optional(string),
    }),
    1,
  ),
  detect: object({
    mcp: optional(array(string)),
    cli: optional(array(string)),
    /** Files at the root of the repository, such as a lockfile. */
    files: optional(array(string)),
    dependencies: optional(
      object({
        'package.json': optional(array(string)),
        Gemfile: optional(array(string)),
        'pyproject.toml': optional(array(string)),
        'go.mod': optional(array(string)),
      }),
    ),
  }),
})

export const recipeSource = object({
  name: string,
  source: oneOf('repository', 'user', 'bundled'),
  file: optional(string),
  loaded: boolean,
  valid: boolean,
  detail: optional(string),
  /** The variables that it reads and this environment does not have. */
  missing: optional(array(string)),
})
