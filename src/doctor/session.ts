// The session that wl doctor runs in, and the ones that it saw and did not count.
import { ADAPTERS } from '../../adapters/index.js'
import { resolveSession } from '../agent/session.js'

export function sessionOf(env: NodeJS.ProcessEnv) {
  const resolved = resolveSession(env)
  return (
    resolved && {
      ...resolved,
      ignored: resolved.ignored.map((candidate) => ({
        ...candidate,
        variables:
          ADAPTERS[candidate.client]?.environment.sessionVariables.filter((name) => env[name]) ??
          [],
      })),
    }
  )
}

export type Session = ReturnType<typeof sessionOf>
