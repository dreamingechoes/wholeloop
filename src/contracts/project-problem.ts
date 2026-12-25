// Why a turn could not work when the reason is not in the task (#549). It goes with the stop of the run
// and with the turn of a reviewer, so what waits for the project is told from what waits for the person.
import { object, oneOf, optional, string } from './schema.js'

export const problemKind = oneOf('base', 'sign-in', 'limit', 'service')
export const projectProblem = object({
  kind: problemKind,
  /** The client that has it. Absent when it is the base or the code host. */
  client: optional(string),
  /** The environment of the turns, when it is what did not start (#609). */
  environment: optional(string),
  /** When the client says that it works again. */
  until: optional(string),
})
