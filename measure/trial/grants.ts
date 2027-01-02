// A policy of before, which is kept apart from the one of now.
import { policyGrant } from '../../src/contracts/policy.js'
import { matches } from '../../src/contracts/validate.js'
import type { Policy } from '../../src/policy/policy.js'
import { readGrant } from '../../src/state/store.js'

export function storedGrant(store: string, id: string): Policy | null {
  const value = readGrant(store, id)
  return matches(policyGrant, value) ? (value as Policy) : null
}
