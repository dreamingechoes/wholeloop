// Ends a turn that passed the tokens that it had. Its client writes down each answer while it works, so its
// limit does not have to wait for the end of the turn (#791).
import { outputTokens } from '../cost/steps.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'

/** Reading the records of a long conversation takes time, and the client waits meanwhile for nobody. */
const EVERY_MS = 1000
/** At most this part of the time of a turn goes in reading what it wrote. */
const SHARE = 10

/** What a turn that used its part says, for a reader whose answer is then missing. */
export const PART_USED = 'It used its part of the tokens.'

/**
 * Whether the turn that began at `from` passed its part. It is asked at each line of the client. Without
 * a part, or for a client that says what it used only at the end, it is always false.
 */
export function partUsed(
  adapter: Pick<ClientAdapter, 'readSession'>,
  context: AdapterContext,
  { from, tokens }: { from: number; tokens: number | undefined },
): (session: string | undefined) => boolean {
  let next = 0
  return (session) => {
    const now = Date.now()
    if (tokens === undefined || !session || !adapter.readSession || now < next) return false
    const entries = adapter.readSession(session, context) ?? []
    next = Date.now() + Math.max(EVERY_MS, (Date.now() - now) * SHARE)
    return outputTokens(entries.filter(({ at }) => Date.parse(at) >= from)) > tokens
  }
}
