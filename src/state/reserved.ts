// The checks that a person reserves for a plan live with its record (#682). A turn in an environment of
// its own never receives that folder, and nothing of it is ever in the repository or beside the spec.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const RESERVED = 'reserved'
export const RESERVED_RULES = 'reserved.md'

export const reservedFolder = (store: string, run: string) => join(store, 'runs', run, RESERVED)

/** Creates the folder with its first file. Says whether it did. */
export function openReserved(store: string, run: string, text: string): boolean {
  const folder = reservedFolder(store, run)
  const file = join(folder, RESERVED_RULES)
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

export const readReservedFile = (store: string, run: string, path: string): string =>
  readFileSync(join(reservedFolder(store, run), path), 'utf8')

export function readReservedRules(store: string, run: string): string | null {
  const file = join(reservedFolder(store, run), RESERVED_RULES)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}
