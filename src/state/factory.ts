// The factory shares its intake signal through the repository's per-user state.
import { factoryState } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { readRepositoryState, writeRepositoryState } from './store.js'

export type FactoryState = Value<typeof factoryState>
export function readFactory(store: string, root: string): FactoryState | null {
  const record = readRepositoryState(store, 'factory', root)
  return matches(factoryState, record) ? record : null
}

export function saveFactory(store: string, root: string, record: FactoryState) {
  writeRepositoryState(store, 'factory', root, record)
}
