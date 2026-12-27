// Asks the host how a change ended. A build, a branch and a change made elsewhere all need it, and
// each one has to say what the host answered when it cannot tell.
import { CliError, EXIT } from '../shared/errors.js'
import type { CodeHost } from './types.js'

/**
 * The merge of a change, or null when it is not merged. A host that cannot answer refuses, because
 * that is not a no.
 */
export function readMerge(host: CodeHost, pull: { number: number; url: string }, next: string) {
  host.requireAuth()
  try {
    return host.merge(pull)
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    throw new CliError(
      `${host.cli} could not read ${pull.url}${detail ? `: ${detail}` : '.'}`,
      EXIT.refused,
      next,
    )
  }
}
