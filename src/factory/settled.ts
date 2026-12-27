// A host lists the checks of a commit as they start, so all of them can have passed while another one is
// still to come (#705). Where the repository requires some, the host waits for them. Where it requires
// none, nobody does, and wl believes a finished list only when two passes in a row read the same one.
import type { CodeHost, HostCheck, MergeRules } from '../hosts/types.js'
import { sha256 } from '../install/files.js'
import { readRepositoryState, writeRepositoryState } from '../state/store.js'

const ANSWER_MS = 20_000
/** Far more than the changes that wait at once, so the file does not grow with every one. */
const KEPT = 50

/** Why the checks of this commit cannot be believed yet, or null when they can. */
export function unsettledChecks(
  { root, store }: { root: string; store: string },
  host: Pick<CodeHost, 'commitChecks'>,
  { checks: required }: Pick<MergeRules, 'checks'>,
  { url, head, checks }: { url: string; head: string; checks: readonly HostCheck[] },
): string | null {
  if (required.length) return null
  const { state, contexts } = host.commitChecks(head, url, Date.now() + ANSWER_MS)
  const short = head.slice(0, 7)
  if (state === 'pending') return `${contexts.join(', ')} has not ended on ${short}`
  if (state === 'failed') return `${contexts.join(', ')} failed on ${short}`
  if (state === 'unknown') return `the code host did not say everything that runs on ${short}`
  const now = sha256(
    JSON.stringify([
      head,
      checks.map(({ name, workflow, bucket }) => [name, workflow, bucket].join('\n')).sort(),
    ]),
  )
  const seen = (readRepositoryState(store, 'checks', root) ?? {}) as Record<string, string>
  if (seen[url] === now) return null
  const { [url]: _before, ...others } = seen
  const kept = Object.entries(others).slice(1 - KEPT)
  writeRepositoryState(store, 'checks', root, Object.fromEntries([...kept, [url, now]]))
  return 'the repository requires no check, so its checks have to say the same in the next pass'
}
