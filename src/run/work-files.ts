// A native client resolves symlinks before checking its directory boundary. Keep a local
// projection during a turn and let the core continue to use the main checkout's work folder.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { RunContext } from '../build/context.js'
import { linkedSpec, shownPath, specPath, WORK_DIR, workFolder } from '../plan/workspace.js'
import { ask } from '../policy/policy.js'

function copy(source: string, destination: string) {
  if (!existsSync(source)) return
  if (!lstatSync(source).isFile()) return ask('The headless work file must be a regular file.')
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
}

export function projectWorkFiles(
  { root, work, run }: RunContext,
  plan: boolean,
  /** A review sees its own prepared folder, and nothing else of the work. */
  review?: string,
) {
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
    if (review)
      for (const name of ['change.diff', 'description.md', 'commits.txt'])
        copy(join(review, name), join(folder, basename(review), name))
    else {
      for (const name of ['spec.md', 'issue.md', 'template.md', 'feedback.md'])
        copy(join(workFolder(root, run.slug), name), join(folder, run.slug, name))
      mkdirSync(join(folder, run.slug), { recursive: true })
    }
  } catch (error) {
    restore()
    throw error
  }
  return () => {
    try {
      if (plan) syncPlanFile(linkedSpec(work, run.slug), specPath(root, run.slug))
    } finally {
      restore()
    }
  }
}

/**
 * Put back the link that a dead controller had replaced with copies. A plan's spec is kept, and
 * when the person changed their own copy since, both are.
 */
export function restoreWorkFiles(
  { root, run }: Pick<RunContext, 'root' | 'run'>,
  work: string,
  plan: boolean,
): string[] {
  const folder = join(work, WORK_DIR)
  const found = lstatSync(folder, { throwIfNoEntry: false })
  if (root === work || !existsSync(work) || found?.isSymbolicLink()) return []
  const done = ['Put the link to the work files back.']
  const [draft, spec] = [linkedSpec(work, run.slug), specPath(root, run.slug)]
  if (plan && existsSync(draft)) {
    const theirs = existsSync(spec) ? readFileSync(spec, 'utf8') : null
    if (theirs === null || statSync(spec).mtimeMs <= statSync(draft).mtimeMs)
      syncPlanFile(draft, spec)
    else if (theirs !== readFileSync(draft, 'utf8')) {
      const kept = join(dirname(spec), 'spec.interrupted.md')
      copy(draft, kept)
      done.push(`Kept your newer spec, and the client's draft as ${shownPath(root, kept)}.`)
    }
  }
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(dirname(folder), { recursive: true })
  symlinkSync(dirname(workFolder(root, run.slug)), folder, 'dir')
  return done
}

/** Copies a plan between the checkout of its turn and the person's work folder. */
export function syncPlanFile(from: string, to: string) {
  if (from !== to) copy(from, to)
}
