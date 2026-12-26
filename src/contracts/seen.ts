// What was seen after wl did something that others see (#690). The end of a command says that it ended,
// and not what the service did.
import { object, oneOf, optional, string } from './schema.js'

const fields = {
  action: oneOf('draft', 'ready', 'merge', 'release', 'flag', 'card', 'task', 'comment', 'notice'),
  /** `not known` is an answer that was lost, or a service that had not caught up. */
  result: oneOf('seen', 'different', 'not seen', 'not known'),
  /** What was asked for, such as a column, a percentage or a title. */
  asked: string,
  /** Where it was looked at. */
  where: optional(string),
  /** What is there, when it is not what was asked for. */
  found: optional(string),
  /** Why nobody saw it. */
  reason: optional(string),
}
export const actionSeen = object(fields)
/** The last one of each action of a run. */
export const actionSeenRecord = object({ ...fields, at: string })
