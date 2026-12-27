// Leaves the proof of each change that a policy finished in the folder that a person chose (#685). It
// runs after work that is already over, so a folder that cannot be written never stops anything.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { readConfig } from '../../check/config.js'
import { SETTINGS, settingIn } from '../../check/settings.js'
import { storedPolicy } from '../../policy/policy.js'
import type { RunState } from '../../state/run-state.js'
import { listRuns } from '../../state/runs.js'
import { readUserConfig } from '../../state/store.js'
import { parseProof, writeProof } from './file.js'
import { readProof } from './read.js'

/** Null while nobody chose one. */
function proofFolder(root: string, store: string, env: NodeJS.ProcessEnv): string | null {
  const value = String(
    [readConfig(root), readUserConfig(store)]
      .map((layer) => settingIn(layer, 'proof-folder'))
      .find((found) => found !== undefined) ?? SETTINGS['proof-folder'].default,
  )
  if (value === 'none') return null
  return value.startsWith('~/') ? join(env.HOME || homedir(), value.slice(2)) : value
}

/** A policy took part, and the change got to where that policy ends or further. */
const finishedByPolicy = (run: RunState): boolean => {
  const { policyDecisions = [], laterDecisions = [], headless, integrated, commit } = run
  const decided = [...policyDecisions, ...laterDecisions].some(({ replaced }) => !replaced)
  return (
    decided &&
    commit !== null &&
    run.phase !== 'dropped' &&
    (headless?.stop?.reason === 'endpoint' || Boolean(integrated) || laterDecisions.length > 0)
  )
}

const inside = (root: string, folder: string) => {
  const path = relative(root, folder)
  return !path || (path !== '..' && !path.startsWith(`..${sep}`) && !path.startsWith(sep))
}

/** What its file already says, to leave it alone when nothing happened since. */
function written(file: string): string | undefined {
  if (!existsSync(file)) return undefined
  try {
    return parseProof(readFileSync(file, 'utf8'))?.proof.recorded
  } catch {
    return undefined
  }
}

/**
 * Write the proof of each change that has none, or whose record changed after it was written. A
 * problem becomes a note.
 */
export function keepProofs(
  place: { root: string; store: string; env: NodeJS.ProcessEnv; now: number },
  notes: string[],
): void {
  const { root, store, env, now } = place
  try {
    const folder = proofFolder(root, store, env)
    if (!folder) return
    // What an earlier policy finished was its to keep, and the person may have moved those files.
    const since = storedPolicy(store, root)?.grantedAt
    if (!since) return
    const runs = listRuns(store, { repo: root }).filter(
      (run) => run.updatedAt >= since && finishedByPolicy(run),
    )
    if (!runs.length) return
    if (inside(root, folder)) {
      notes.push(
        `No proof was written: proof-folder is inside the project, and its files would be part of the next change. Choose another one with wl config set proof-folder <folder>.`,
      )
      return
    }
    mkdirSync(folder, { recursive: true })
    for (const run of runs) {
      const file = join(folder, `${run.id}.html`)
      if (written(file) === run.updatedAt) continue
      try {
        writeProof(file, readProof(run.id, { store, env, now }))
      } catch (error) {
        notes.push(`${run.slug}: its proof was not written. ${(error as Error).message}`)
      }
    }
  } catch (error) {
    notes.push(`No proof was written: ${(error as Error).message}`)
  }
}
