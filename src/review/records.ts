// The reviews of a repository share one file. Reviewers that work at the same time record in it, so
// each change is made on what is there at that moment and nothing else.
import { ask } from '../policy/policy.js'
import { type ReviewSession, readReviews, saveReviews } from '../state/reviews.js'
import { takeRepositoryTask } from '../state/store.js'

const WAIT_MS = 10_000

/**
 * Take the file of the reviews, and return how to let it go. Always let it go, also after an error.
 * Refuses when another one has it for too long.
 */
export async function holdReviews(store: string, root: string, wait: boolean) {
  const until = Date.now() + (wait ? WAIT_MS : 0)
  for (;;) {
    const unlock = takeRepositoryTask(store, root, 'reviews')
    if (unlock) return unlock
    if (Date.now() >= until) return ask('Another review command is recording evidence. Try again.')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** One review by its id, or undefined. */
export const findReview = (store: string, root: string, id: string) =>
  readReviews(store, root).find((record) => record.id === id)

/** Adds a review, or puts it in the place of the one with its id. */
export async function keepReview(store: string, root: string, record: ReviewSession) {
  const unlock = await holdReviews(store, root, true)
  try {
    const records = readReviews(store, root)
    saveReviews(store, root, [...records.filter(({ id }) => id !== record.id), record])
  } finally {
    unlock()
  }
}

/** Changes one review and returns it as it was saved. */
export async function changeReview(
  store: string,
  root: string,
  id: string,
  change: (record: ReviewSession) => void,
): Promise<ReviewSession> {
  const unlock = await holdReviews(store, root, true)
  try {
    const records = readReviews(store, root)
    const record = records.find((item) => item.id === id)
    if (!record) throw new Error(`The review ${id} is no longer recorded.`)
    change(record)
    saveReviews(store, root, records)
    return record
  } finally {
    unlock()
  }
}
