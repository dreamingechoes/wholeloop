// The errors that an error tracker saw after a release. Whatever else a tracker answers, such as a
// trace or a user, has no field here, so it is never recorded.
import { array, literal, number, object, oneOf, optional, string } from './schema.js'
import { clientSession } from './shared.js'

const fields = {
  id: string,
  title: string,
  count: number,
  firstSeen: string,
  people: optional(number),
  location: optional(string),
  url: optional(string),
}
export const productError = object(fields)

const channel = oneOf('command', 'client-tool', 'person')
const evidence = oneOf('observed', 'unavailable')
const state = oneOf('read', 'no answer', 'unreadable', 'not read')

export const errorReading = object({
  /** When the change reached people. An error first seen before it is only counted. */
  since: string,
  channel,
  state,
  evidence,
  /** The new ones, the most frequent first. */
  errors: array(productError),
  /** New ones that are not in the list, because it is long. */
  others: number,
  before: number,
  /** Entries without a field that wl needs. */
  skipped: number,
  detail: optional(string),
  call: optional(object({ session: clientSession, id: string })),
})

export const knownError = object({ id: string, note: string })

export const errorReport = object({
  since: string,
  channel,
  state,
  evidence,
  errors: array(object({ ...fields, touched: optional(literal(true)) })),
  others: number,
  before: number,
  known: array(knownError),
  skipped: number,
  detail: optional(string),
})

/** The change that a fix repairs, and the error that it starts from. */
export const repairOrigin = object({ run: string, slug: string, error: productError })
