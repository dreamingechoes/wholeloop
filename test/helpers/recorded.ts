// One recorded event of each type, for tests that need a real one of a type that they are not about.
import { readFileSync } from 'node:fs'
import type { RunEvent } from '../../src/state/events.js'

const recorded = readFileSync('test/fixtures/events/recorded.jsonl', 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line) as RunEvent)

export const example = <T extends RunEvent['type']>(type: T) => {
  const found = recorded.find((event) => event.type === type)
  if (!found) throw new Error(`No recorded example of ${type}.`)
  return found as Extract<RunEvent, { type: T }>
}
