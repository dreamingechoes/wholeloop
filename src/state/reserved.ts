// The checks that a person reserves for a plan live with its record (#682). A turn in an environment of
// its own never receives that folder, and nothing of it is ever in the repository or beside the spec.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeWriting } from './written-by.js'

export const RESERVED = 'reserved'
export const RESERVED_RULES = 'reserved.md'

/**
 * Where the checks that the builder must not see are. Do not write this path in anything that a
 * turn receives.
 */
export const reservedFolder = (store: string, run: string) => join(store, 'runs', run, RESERVED)

/**
 * Where a model leaves what it wrote until wl has tried it (#684). It is read as a run of its own, so
 * nothing of it can be taken for the folder that the person or a policy approved.
 */
export const draftOf = (run: string) => `${run}/reserved-draft`

/**
 * Remove the checks that are being written for a plan, before they are kept. The ones that were
 * approved stay.
 */
export const clearDraft = (store: string, run: string): void =>
  rmSync(join(store, 'runs', draftOf(run)), { recursive: true, force: true })

/** Writes the rules last, so that a folder with rules always has their files. */
export function writeReservedFiles(
  store: string,
  run: string,
  text: string,
  files: readonly { path: string; content: string }[],
): void {
  const folder = reservedFolder(store, run)
  beforeWriting(store)
  // A draft is written again from the start. What a person has there is theirs, and it stays.
  if (run.endsWith('/reserved-draft')) rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  for (const { path, content } of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), content)
  }
  writeFileSync(join(folder, RESERVED_RULES), text)
}

/** Creates the folder with its first file. Says whether it did. */
export function openReserved(store: string, run: string, text: string): boolean {
  const folder = reservedFolder(store, run)
  const file = join(folder, RESERVED_RULES)
  beforeWriting(store)
  mkdirSync(folder, { recursive: true })
  if (existsSync(file)) return false
  writeFileSync(file, text)
  return true
}

export interface ReservedFile {
  path: string
  /** Its content and whether it can be run, which is all that a check can depend on. */
  hash: string
}

/** Every file of the folder but the rules, by its path inside it. */
export function reservedFiles(store: string, run: string): ReservedFile[] {
  const folder = reservedFolder(store, run)
  const found: ReservedFile[] = []
  const read = (inside: string) => {
    for (const name of readdirSync(join(folder, inside)).sort()) {
      const path = inside ? `${inside}/${name}` : name
      if (path === RESERVED_RULES || name === '.DS_Store') continue
      const seen = statSync(join(folder, path))
      if (seen.isDirectory()) read(path)
      else if (seen.isFile())
        found.push({
          path,
          hash: createHash('sha256')
            .update(seen.mode & 0o100 ? 'x' : '-')
            .update(readFileSync(join(folder, path)))
            .digest('hex'),
        })
    }
  }
  if (existsSync(folder)) read('')
  return found
}

/**
 * One file of the reserved checks. It throws when it is missing, because an approved check cannot
 * disappear in silence.
 */
export const readReservedFile = (store: string, run: string, path: string): string =>
  readFileSync(join(reservedFolder(store, run), path), 'utf8')

/** The rules that the reserved checks prove, or null when the plan has none. */
export function readReservedRules(store: string, run: string): string | null {
  const file = join(reservedFolder(store, run), RESERVED_RULES)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}
