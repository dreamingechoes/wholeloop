// QA has its own history. It cannot grant approval or affect the review score of an earlier run.
import { type QaReading, qaReading } from '../contracts/qa.js'
import { array } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

const readings = array(qaReading)

/** A corrupt round must never be treated as an empty list of failures. */
export function readQa(store: string, root: string): QaReading[] {
  const value = readRepositoryState(store, 'qa', root)
  if (value === null) return []
  if (!matches(readings, value)) throw new Error('The acceptance readings could not be read.')
  return value
}

/** One command holds the repository task and saves each answer before it starts dependent work. */
export function saveQa(store: string, root: string, saved: QaReading[], round: QaReading) {
  writeRepositoryState(store, 'qa', root, [...saved.filter((item) => item.id !== round.id), round])
}
