// Names the code that turns the events of a run into its state. What an installed wl keeps of a run is only
// believed by the same code, and nobody has to remember to change a number.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Changes with any file that says how the events of a run become its state. */
export function readStates(root) {
  const hash = createHash('sha256')
  for (const folder of ['contracts', 'shared', 'state']) {
    const files = readdirSync(join(root, 'src', folder), { recursive: true })
    for (const file of files.filter((name) => name.endsWith('.ts')).sort())
      hash.update(readFileSync(join(root, 'src', folder, file)))
  }
  return hash.digest('hex').slice(0, 16)
}
