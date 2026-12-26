// Where new work starts when a policy merges by itself (#646). Each merge leaves the checkout of the
// person one commit behind, nobody is there to pull it, and wl does not move a branch that they may have
// open. So the work starts from what origin has.
import { mergesAlone } from '../policy/later.js'
import { storedPolicy } from '../policy/policy.js'
import { commitsBehind, contains, fetchBranch } from '../shared/git.js'

export function startPoint(root: string, store: string, name: string, fetch = true): string {
  if (!mergesAlone(storedPolicy(store, root), root, store)) return name
  if (fetch) fetchBranch(root, name)
  const remote = `origin/${name}`
  // Commits that only the person has are theirs to publish, and the ordinary rules say so.
  return commitsBehind(root, name) && contains(root, `refs/heads/${name}`, remote) ? remote : name
}
