// Which client session a command runs in, asked of every adapter, so the core never names a
// client (#129). The first adapter that recognises the environment wins.
import { ADAPTERS } from '../../adapters/index.js'
import type { ClientSession } from '../state/events.js'

export function detectSession(env: NodeJS.ProcessEnv): ClientSession | null {
  for (const adapter of Object.values(ADAPTERS)) {
    const id = adapter.session(env)
    if (id) return { client: adapter.id, id }
  }
  return null
}
