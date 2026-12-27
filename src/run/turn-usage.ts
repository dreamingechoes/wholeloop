// Find what a finished turn used. A client killed at a refusal can record its usage a moment after
// it is gone, and one that never does must not leave the cost of the whole day unknown.
import type { AdapterContext, ClientAdapter, SessionEntry } from '../install/adapter.js'
import { patience } from '../shared/clock.js'

/** WHOLELOOP_LATE_USAGE_MS shortens it for tests of turns that never record any. */
const LATE_MS = 2000
const EVERY_MS = 200

/** Whether the client wrote what the turn used. Without it the cost is unknown, and not zero. */
export const usedTokens = (entries: readonly SessionEntry[]) => entries.some(({ usage }) => usage)

/**
 * The turn's own entries, waiting briefly for a late usage. Null when the client keeps no records
 * wl can read: none of its turns could ever be measured, so its cost stays unknown.
 */
export async function turnEntries(
  adapter: Pick<ClientAdapter, 'readSession' | 'canReadStore'>,
  session: string | undefined,
  context: AdapterContext,
  { from, to }: { from: number; to: number },
): Promise<SessionEntry[] | null> {
  const until = Date.now() + patience(context.env, 'WHOLELOOP_LATE_USAGE_MS', LATE_MS)
  for (;;) {
    const entries = session ? (adapter.readSession?.(session, context) ?? null) : null
    const own = (entries ?? []).filter(({ at }) => Date.parse(at) >= from && Date.parse(at) <= to)
    if (usedTokens(own)) return own
    if (!adapter.readSession || (!entries && adapter.canReadStore?.(context) === false)) return null
    if (!session || Date.now() >= until) return own
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS))
  }
}
