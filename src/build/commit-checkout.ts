// The files of one commit in a folder of their own, removed whatever happens. A trial and a measure need
// what was committed, and never what the person has open in their checkout.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addWorktree, git } from '../shared/git.js'
import { untilCleaned } from '../shared/interrupt.js'
import { realPath } from '../state/location.js'

/**
 * Do something with the files of a commit. The folder is removed when it ends, also when it fails
 * or `wl` is interrupted.
 */
export const inCommit = <T>(
  root: string,
  commit: string,
  { prefix, name }: { prefix: string; name: string },
  use: (checkout: string) => Promise<T>,
): Promise<T> =>
  untilCleaned(async () => {
    const folder = realPath(mkdtempSync(join(tmpdir(), prefix)))
    const checkout = join(folder, name)
    let added = false
    try {
      addWorktree(root, checkout, ['--detach', checkout, commit])
      added = true
      return await use(checkout)
    } finally {
      if (added) git(root, ['worktree', 'remove', '--force', '--force', checkout])
      rmSync(folder, { recursive: true, force: true })
    }
  })
