// A native client resolves symlinks before checking its directory boundary. Keep a local
// projection during a turn and let the core continue to use the main checkout's work folder.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { LAST_FAILURE } from '../build/attempts.js'
import type { RunContext } from '../build/context.js'
import { WL_FILES } from '../plan/kept.js'
import { ask } from '../policy/policy.js'
import { SUMMARY } from '../pr/summary.js'
import { linkedSpec, shownPath, specPath, WORK_DIR, workFolder } from '../workspace/paths.js'
import { EARLIER_BUILD } from './earlier-build.js'

function copy(source: string, destination: string) {
  if (!existsSync(source)) return
  if (!lstatSync(source).isFile()) return ask('The headless work file must be a regular file.')
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
}

/** Texts that belong to the plan or the turn, and are never the script of a check. */
// The summary goes both ways like a script, because the build writes it in one turn or in several.
const TEXTS = new Set([
  ...[...WL_FILES].filter((name) => name !== SUMMARY),
  'feedback.md',
  'brief.md',
  'problem.md',
  'spec.interrupted.md',
  EARLIER_BUILD,
  LAST_FAILURE,
])

/**
 * Copies the scripts that criteria run from next to the spec. Without them a headless build could
 * never pass such a criterion, and what a turn writes there would be lost with its copies.
 */
function copyScripts(from: string, to: string) {
  if (!existsSync(from)) return
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.') || TEXTS.has(entry.name)) continue
    const [source, destination] = [join(from, entry.name), join(to, entry.name)]
    const there = lstatSync(destination, { throwIfNoEntry: false })
    // A link in the person's folder would send the text of the turn somewhere else.
    if (there && !there.isFile()) continue
    if (!there || !readFileSync(source).equals(readFileSync(destination))) copy(source, destination)
  }
}

/**
 * Put the files of the work inside the checkout of a turn, and give the function that puts the link
 * back. Call it always, also when the turn fails.
 */
export function projectWorkFiles(
  { root, work, run }: RunContext,
  plan: boolean,
  /** A review sees its own prepared folder, and nothing else of the work. */
  review?: string,
  /** Files that only this turn needs, so they never stay with the plan. */
  extra: Record<string, string> = {},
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
      copyScripts(workFolder(root, run.slug), join(folder, run.slug))
      for (const [name, text] of Object.entries(extra))
        writeFileSync(join(folder, run.slug, name), text)
    }
  } catch (error) {
    restore()
    throw error
  }
  return () => {
    try {
      if (plan) syncPlanFile(linkedSpec(work, run.slug), specPath(root, run.slug))
      if (!review) copyScripts(join(folder, run.slug), workFolder(root, run.slug))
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
  copyScripts(join(folder, run.slug), workFolder(root, run.slug))
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(dirname(folder), { recursive: true })
  symlinkSync(dirname(workFolder(root, run.slug)), folder, 'dir')
  return done
}

/** Copies a plan between the checkout of its turn and the person's work folder. */
export function syncPlanFile(from: string, to: string) {
  if (from !== to) copy(from, to)
}
