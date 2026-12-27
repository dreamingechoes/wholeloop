// Reviews of work without a wholeloop run belong to the same repository's private store.
import { reviewSession } from '../contracts/review.js'
import { array, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { processState } from '../shared/processes.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

export type ReviewSession = Value<typeof reviewSession>
const sessions = array(reviewSession)

/**
 * The reviews of work that `wl` did not plan. It throws when they cannot be read, so that nobody
 * takes a lost review for one that never was.
 */
export function readReviews(store: string, root: string): ReviewSession[] {
  const value = readRepositoryState(store, 'reviews', root)
  if (value === null) return []
  if (!matches(sessions, value)) throw new Error('The review records could not be read.')
  return value
}

/** Replace all of them. The caller read them before and adds its own. */
export function saveReviews(store: string, root: string, records: ReviewSession[]) {
  writeRepositoryState(store, 'reviews', root, records)
}

/** The reviews with a client at work now, whose checkouts are in use although no run names them. */
export const reviewsAtWork = (store: string, root: string): string[] =>
  readReviews(store, root)
    .filter(({ angles }) =>
      angles?.some(({ working }) => working && processState(working) === 'same'),
    )
    .map(({ id }) => id)
