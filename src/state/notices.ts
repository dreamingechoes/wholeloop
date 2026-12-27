// What the person was told, or is still to be told, about the factory (#550). It is kept by cause, so a
// restart repeats nothing, and a cause that ended and came back is told again.
import { notificationState } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { array, number, object, oneOf, optional, string } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

const notice = object({
  /** The cause. The same one is told once. */
  key: string,
  kind: oneOf('policy', 'paused', 'review', 'empty', 'summary', 'goal'),
  text: string,
  next: string,
  url: optional(string),
  /** When it was first seen, which says whether it had to wait for the morning. */
  at: string,
  sends: number,
  state: optional(notificationState),
})
const record = object({
  notices: array(notice),
  /** Until when the last summary told. */
  summary: optional(string),
})
export type StoredNotice = Value<typeof notice>
type Notices = Value<typeof record>

/**
 * What the person was already told. Empty when it cannot be read, so a notice can come twice and
 * never gets lost.
 */
export function readNotices(store: string, root: string): Notices {
  const kept = readRepositoryState(store, 'notices', root)
  return matches(record, kept) ? (kept as Notices) : { notices: [] }
}

/** Replace what is kept with this. The caller has read it before. */
export const saveNotices = (store: string, root: string, notices: Notices) =>
  writeRepositoryState(store, 'notices', root, notices)
