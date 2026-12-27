// Costs that can be read again from the session files, kept only because that is slow (#600). They are
// no record: a file that cannot be read or written costs time and nothing else.

import { object, record, string, type Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { viewCost } from '../contracts/view.js'
import { readViewFile, writeViewFile } from './store.js'

const keptCost = object({ key: string, cost: viewCost })
const keptCosts = object({ version: string, costs: record(keptCost) })
export type KeptCost = Value<typeof keptCost>

/** Changes when a cost is counted in another way, so nothing counted before is shown as new. */
const VERSION = '2'
const FILE = 'costs.json'

/**
 * What was read before, or nothing when the file is of another version or broken. It never fails.
 */
export function readKeptCosts(store: string): Record<string, KeptCost> {
  try {
    const value: unknown = JSON.parse(readViewFile(store, FILE) ?? 'null')
    return matches(keptCosts, value) && value.version === VERSION ? value.costs : {}
  } catch {
    return {}
  }
}

/**
 * Keeps the costs that were worked out, for the next time. A disk that refuses it is not an error.
 */
export function saveKeptCosts(store: string, costs: Record<string, KeptCost>): void {
  try {
    writeViewFile(store, FILE, `${JSON.stringify({ version: VERSION, costs })}\n`)
  } catch {
    // The next look reads them again.
  }
}
