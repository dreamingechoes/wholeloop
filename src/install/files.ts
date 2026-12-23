// Installs and removes skill files while knowing exactly which bytes are ours: an ownership
// record lists every file written with its hash, so edits by the person are kept and files we
// did not write are never touched.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import type { AccessRecord } from './access.js'

export const RECORD = '.wholeloop-install.json'

export interface InstallRecord {
  schema: 'wholeloop/install@1'
  client: string
  version: string
  files: { path: string; sha256: string }[]
  /** The entry added to the client's settings, so that it can be taken back (#463). */
  access?: AccessRecord
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

export function readRecord(dir: string): InstallRecord | null {
  const file = join(dir, RECORD)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as InstallRecord
  } catch {
    return null
  }
}

const writeRecord = (dir: string, record: InstallRecord) =>
  writeFileSync(join(dir, RECORD), `${JSON.stringify(record, null, 2)}\n`)

export function recordAccess(dir: string, access: AccessRecord): void {
  const record = readRecord(dir)
  if (record) writeRecord(dir, { ...record, access })
}

export interface InstallResult {
  status: 'installed' | 'updated' | 'already installed' | 'refused'
  written: string[]
  kept: string[]
  foreign: string[]
}

/** files maps a path relative to dir to its content. */
export function installFiles(
  dir: string,
  client: string,
  version: string,
  files: Record<string, string>,
): InstallResult {
  const record = readRecord(dir)
  const owned = new Map(record?.files.map((file) => [file.path, file.sha256]) ?? [])
  const written: string[] = []
  const kept: string[] = []
  const foreign: string[] = []
  const plan: [path: string, content: string][] = []
  for (const [path, content] of Object.entries(files)) {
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
  if (foreign.length) return { status: 'refused', written, kept, foreign }
  if (!plan.length && record?.version === version)
    return { status: 'already installed', written, kept, foreign }
  for (const [path, content] of plan) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
    written.push(path)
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
    files: recordFiles,
  })
  return { status: record ? 'updated' : 'installed', written, kept, foreign }
}

export function uninstallFiles(dir: string): { removed: string[]; kept: string[] } | null {
  const record = readRecord(dir)
  if (!record) return null
  const removed: string[] = []
  const kept: string[] = []
  for (const { path, sha256: hash } of record.files) {
    const target = join(dir, path)
    if (!existsSync(target)) continue
    if (sha256(readFileSync(target, 'utf8')) === hash) {
      rmSync(target)
      removed.push(path)
      removeEmptyParents(dirname(target), dir)
    } else kept.push(path)
  }
  rmSync(join(dir, RECORD), { force: true })
  return { removed, kept }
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
