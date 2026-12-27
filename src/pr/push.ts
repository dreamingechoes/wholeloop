// Publishing a branch is the same for a build and for a branch that a person wrote (#592).

import { hostSilent, silentHost } from '../hosts/answer.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'

/** Pushes a branch. Never with force: an unexpected remote state is the person's to see. */
export function pushBranch(root: string, branch: string): void {
  try {
    git(root, ['push', '--quiet', '--set-upstream', 'origin', branch])
  } catch (error) {
    if (hostSilent(error))
      throw new CliError(
        silentHost(`${branch} was not pushed`),
        EXIT.refused,
        'try again once it answers. Nothing was published.',
      )
    throw new CliError(
      `The push of ${branch} was rejected, probably because the remote branch has changed. wl never force-pushes.`,
      EXIT.refused,
      `ask the person to look at the remote ${branch} before trying again.`,
    )
  }
}
