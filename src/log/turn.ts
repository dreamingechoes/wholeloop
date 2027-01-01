// A turn that ended, for the log: what it did, what it took and which wl ran it.
import type { headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { turnLine } from '../run/turn-line.js'
import { versionWords } from '../shared/installed.js'
import type { RunEvent } from '../state/events.js'

type Turn = Value<typeof headlessTurn>

/**
 * The version that started the turn, and not the one that recorded its end: after a crash, a later
 * wl can measure what an earlier one left.
 */
const startedBy = (before: readonly RunEvent[]) =>
  before.filter((event) => event.type === 'headless.turn-started').at(-1)?.wl ?? null

/** The end of a turn as a line of its story. `before` is what its run recorded until then. */
export const turnText = (turn: Turn, before: readonly RunEvent[]) =>
  `Turn ended, ${turnLine(turn)} It ran with ${versionWords(startedBy(before) ?? undefined)}.`

/** What a script reads of a turn that ended. The version is null when its record does not say it. */
export const turnFacts = (turn: Turn, before: readonly RunEvent[]) => ({
  seconds: turn.seconds,
  tokens: turn.tokens,
  wl: startedBy(before),
})
