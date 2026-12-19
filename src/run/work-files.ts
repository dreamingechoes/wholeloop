// A native client resolves symlinks before checking its directory boundary. Keep a local
// projection during a turn and let the core continue to use the main checkout's work folder.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { RunContext } from '../build/context.js'
import { specPath, WORK_DIR } from '../plan/workspace.js'
import { ask } from '../policy/policy.js'

function copy(source: string, destination: string) {
  if (!existsSync(source)) return
  if (!lstatSync(source).isFile()) return ask('The headless work file must be a regular file.')
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
}

export function projectWorkFiles({ root, work, run }: RunContext, plan: boolean) {
  if (root === work) return () => {}
  const folder = join(work, WORK_DIR)
  if (!lstatSync(folder).isSymbolicLink())
    return ask('Inspect the headless work folder before continuing.')
  const target = readlinkSync(folder)
  unlinkSync(folder)
  const restore = () => {
    rmSync(folder, { recursive: true, force: true })
    symlinkSync(target, folder, 'dir')
  }
  try {
    mkdirSync(folder, { recursive: true })
    for (const name of ['spec.md', 'issue.md', 'feedback.md'])
      copy(join(root, WORK_DIR, run.slug, name), join(folder, run.slug, name))
    mkdirSync(join(folder, run.slug), { recursive: true })
  } catch (error) {
    restore()
    throw error
  }
  return () => {
    try {
      if (plan) syncPlanFile(work, root, run.slug)
    } finally {
      restore()
    }
  }
}

export function syncPlanFile(from: string, to: string, slug: string) {
  if (from !== to) copy(specPath(from, slug), specPath(to, slug))
}
