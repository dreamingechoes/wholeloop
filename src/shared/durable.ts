// The system keeps what a program writes in memory for a while. This waits until the disk has it, for what must
// still be there after a power cut (#798). It costs some milliseconds, so most writes do not ask for it.
import { closeSync, fsyncSync, openSync } from 'node:fs'

/** Some file systems cannot do this for a folder, and there its names are as safe as they can be. */
const WITHOUT = ['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES']

/**
 * Wait until the disk has this file, or the names of this folder. A new or a replaced file needs both: its
 * content is useless when the folder still has the name of the one before.
 */
export function onDisk(path: string): void {
  let open: number
  try {
    open = openSync(path, 'r')
  } catch (error) {
    if (WITHOUT.includes((error as NodeJS.ErrnoException).code ?? '')) return
    throw error
  }
  try {
    fsyncSync(open)
  } catch (error) {
    if (!WITHOUT.includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  } finally {
    closeSync(open)
  }
}
