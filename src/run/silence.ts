// How long a client can say nothing before its turn ends. Each client has its own, because some print each word
// and others only whole answers, and the person can give it another.
import { readConfig } from '../check/config.js'
import { resolvedSetting } from '../check/settings.js'
import { duration } from '../cost/report.js'
import type { ClientAdapter } from '../install/adapter.js'
import type { Silence } from '../shared/silence.js'
import { readUserConfig } from '../state/store.js'

const MINUTE = 60_000

/** Nothing when the person wants no limit, or when the client does not say that a command begins. */
export function silenceOf(
  root: string,
  store: string,
  adapter: ClientAdapter,
): Silence | undefined {
  const own = adapter.headless.silence
  const { value } = resolvedSetting('turn-silence', readConfig(root), readUserConfig(store))
  if (!own || value === 'none') return undefined
  return {
    limitMs: (value === 'auto' ? own.minutes : Number(value)) * MINUTE,
    working: own.working,
  }
}

/** Why the turn ended, with what its client did last. */
export const silentText = (seconds: number, last: string | undefined) =>
  `The client said nothing for ${duration(seconds)} and had no command at work.${last ? ` The last thing that it did: ${last}.` : ''}`
