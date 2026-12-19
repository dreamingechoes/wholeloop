// Reviews of work without a wholeloop run belong to the same repository's private store.
import { reviewSession } from '../contracts/review.js'
import { array, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

export type ReviewSession = Value<typeof reviewSession>
const sessions = array(reviewSession)
export function readReviews(store: string, root: string): ReviewSession[] {
  const value = readRepositoryState(store, 'reviews', root)
  if (value === null) return []
  if (!matches(sessions, value)) throw new Error('The review records could not be read.')
  return value
}
export function saveReviews(store: string, root: string, records: ReviewSession[]) {
  writeRepositoryState(store, 'reviews', root, records)
}
