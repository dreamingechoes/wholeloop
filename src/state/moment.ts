// What the record of a change had when somebody looked at it (#687).
import type { RunEvent } from './events.js'

/** These tell somebody about the work, and the work stays where it was. */
const ONLY_TOLD: readonly RunEvent['type'][] = [
  ...(['factory.escalated', 'factory.notified', 'factory.commented'] as const),
  ...(['factory.moved', 'factory.seen'] as const),
]

/** What the record of a change had when somebody looked. It only grows, so its length says it. */
export const momentOf = (run: string, events: readonly RunEvent[]) =>
  `${run}:${events.filter(({ type }) => !ONLY_TOLD.includes(type)).length}`
