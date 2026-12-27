// Says once that wl view exists, to who has work in several projects and never opened it (#602).

import { detectSession } from '../agent/session.js'
import type { SkillInvoker } from '../agent/skill.js'
import { HEADLESS } from '../shared/headless.js'
import { listRuns } from '../state/runs.js'
import { readRepos, readViewFile, writeViewFile } from '../state/store.js'

const SAID = 'hinted'

/** The line, or null when it is of no use or was already said. */
export function viewHint(
  store: string,
  env: NodeJS.ProcessEnv,
  invoke: SkillInvoker,
  now = new Date(),
): string | null {
  // The cheap questions go first, because reading every record takes longer.
  if (env[HEADLESS] || readRepos(store).length < 2) return null
  if (readViewFile(store, 'index.html') !== null || readViewFile(store, SAID) !== null) return null
  const projects = new Set(listRuns(store).map(({ repo }) => repo)).size
  if (projects < 2) return null
  try {
    writeViewFile(store, SAID, `${now.toISOString()}\n`)
  } catch {
    // Where the store cannot be written, it would come back every time.
    return null
  }
  const command = detectSession(env) ? invoke('wl-view', '').command.trim() : 'wl view'
  return `See the work of your ${projects} projects in one page: ${command}`
}
