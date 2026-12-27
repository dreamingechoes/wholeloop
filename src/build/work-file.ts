// The path of a file of the work, as whoever reads the answer can open it.
import { join } from 'node:path'
import { HEADLESS } from '../policy/policy.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { shownPath, WORK_DIR, workFolder } from '../workspace/paths.js'

/**
 * A file of the work, as this step can open it. A headless turn may only read its own checkout,
 * where the work folder is at hand; anyone else gets the path of the file itself.
 */
export function workFile(root: string, run: RunState, name: string, io: Io): string {
  const linked = join(WORK_DIR, run.slug, name)
  return io.env[HEADLESS] ? linked : shownPath(root, join(workFolder(root, run.slug), name))
}
