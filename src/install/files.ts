// Installs and removes skill files while knowing exactly which bytes are ours: an ownership
// record lists every file written with its hash, so edits by the person are kept and files we
// did not write are never touched.
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'
import type { AccessRecord } from './access.js'

/**
 * The list of what was installed in a folder. Without it nothing there counts as ours, and
 * uninstalling removes nothing.
 */
export const RECORD = '.wholeloop-install.json'

export interface InstallRecord {
  schema: 'wholeloop/install@1'
  client: string
  version: string
  files: { path: string; sha256: string }[]
  /** The entry added to the client's settings, so that it can be taken back (#463). */
  access?: AccessRecord
}

/** What identifies the text of a file. */
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** A project's record is shared through Git, so it must not decide about files somewhere else. */
function inside(dir: string, path: string): boolean {
  const parts = normalize(path).split(sep)
  if (isAbsolute(path) || parts[0] === '..') return false
  // The person can link the skills folder to their dotfiles. Below it a link is never ours,
  // even a dangling one that a write would follow to create a file elsewhere.
  let current = dir
  for (const part of parts) {
    current = join(current, part)
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return false
  }
  return true
}

/**
 * What `wl` wrote in a folder, or null. A path that leads out of the folder is ignored, whoever
 * wrote it there.
 */
export function readRecord(dir: string): InstallRecord | null {
  const file = join(dir, RECORD)
  if (!inside(dir, RECORD) || !existsSync(file)) return null
  try {
    const record = JSON.parse(readFileSync(file, 'utf8')) as InstallRecord
    return { ...record, files: record.files.filter(({ path }) => inside(dir, path)) }
  } catch {
    return null
  }
}

const writeRecord = (dir: string, record: InstallRecord) =>
  writeFileSync(join(dir, RECORD), `${JSON.stringify(record, null, 2)}\n`)

/** Remember a permission that was given, so that uninstalling takes it back. */
export function recordAccess(dir: string, access: AccessRecord): void {
  const record = readRecord(dir)
  if (record) writeRecord(dir, { ...record, access })
}

type RecordedFile = InstallRecord['files'][number]

/** The recorded files still on disk, apart by whether they have the text that wl wrote. */
export function onDisk(
  dir: string,
  files: RecordedFile[],
): { same: RecordedFile[]; edited: RecordedFile[] } {
  const same: RecordedFile[] = []
  const edited: RecordedFile[] = []
  for (const file of files) {
    const target = join(dir, file.path)
    if (!existsSync(target)) continue
    if (sha256(readFileSync(target, 'utf8')) === file.sha256) same.push(file)
    else edited.push(file)
  }
  return { same, edited }
}

/** What the record has and this version no longer brings. */
export const retiredFiles = (record: InstallRecord | null, files: Record<string, string>) =>
  (record?.files ?? []).filter(({ path }) => !Object.hasOwn(files, path))

export interface InstallResult {
  status: 'installed' | 'updated' | 'already installed' | 'refused'
  written: string[]
  /** Written by an earlier version and not part of this one. */
  removed: string[]
  kept: string[]
  foreign: string[]
}

/**
 * Writes the given files in a folder, each by its path in it, and takes away what an earlier
 * version left. A file that somebody edited stays as it is. One that wl did not write refuses the
 * whole installation, before anything is written.
 */
export function installFiles(
  dir: string,
  client: string,
  version: string,
  files: Record<string, string>,
): InstallResult {
  const record = readRecord(dir)
  const owned = new Map(record?.files.map((file) => [file.path, file.sha256]) ?? [])
  const written: string[] = []
  const removed: string[] = []
  const kept: string[] = []
  const foreign: string[] = inside(dir, RECORD) ? [] : [RECORD]
  const plan: [path: string, content: string][] = []
  for (const [path, content] of Object.entries(files)) {
    if (!inside(dir, path)) {
      foreign.push(path)
      continue
    }
    const target = join(dir, path)
    if (!existsSync(target)) {
      plan.push([path, content])
      continue
    }
    const current = sha256(readFileSync(target, 'utf8'))
    const recorded = owned.get(path)
    if (recorded === undefined) foreign.push(path)
    else if (recorded !== current) kept.push(path)
    else if (current !== sha256(content)) plan.push([path, content])
  }
  // Refuse before writing anything, so a foreign file never leaves a half-done installation.
  if (foreign.length) return { status: 'refused', written, removed, kept, foreign }
  const retired = retiredFiles(record, files)
  const { same, edited } = onDisk(dir, retired)
  kept.push(...edited.map(({ path }) => path))
  // A retired file that the person removed is on neither list, and only has to leave the record.
  if (!plan.length && record?.version === version && edited.length === retired.length)
    return { status: 'already installed', written, removed, kept, foreign }
  for (const [path, content] of plan) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
    written.push(path)
  }
  for (const { path } of same) {
    removeOwned(dir, path)
    removed.push(path)
  }
  const recordFiles = Object.entries(files).map(([path, content]) => ({
    path,
    // A kept edit stays owned under its original hash, so a later upgrade still recognises it.
    sha256: kept.includes(path) ? (owned.get(path) as string) : sha256(content),
  }))
  mkdirSync(dir, { recursive: true })
  writeRecord(dir, {
    ...record,
    schema: 'wholeloop/install@1',
    client,
    version,
    // An edited file stays owned too: forgetting it would make a later version that brings it
    // again refuse to install.
    files: [...recordFiles, ...edited],
  })
  return { status: record ? 'updated' : 'installed', written, removed, kept, foreign }
}

/**
 * Remove what `wl` wrote. A file that somebody edited stays and is named. Null when nothing was
 * installed.
 */
export function uninstallFiles(dir: string): { removed: string[]; kept: string[] } | null {
  const record = readRecord(dir)
  if (!record) return null
  const { same, edited } = onDisk(dir, record.files)
  for (const { path } of same) removeOwned(dir, path)
  rmSync(join(dir, RECORD), { force: true })
  return { removed: same.map(({ path }) => path), kept: edited.map(({ path }) => path) }
}

function removeOwned(dir: string, path: string): void {
  const target = join(dir, path)
  rmSync(target)
  removeEmptyParents(dirname(target), dir)
}

function removeEmptyParents(from: string, stop: string): void {
  for (
    let current = from;
    current.startsWith(stop) && current !== stop;
    current = dirname(current)
  ) {
    if (readdirSync(current).length) return
    rmdirSync(current)
  }
}
