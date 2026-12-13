// The inventory reads repository files only, including when a project uses symlinks for rules.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export function inside(root: string, file: string): boolean {
  const path = relative(root, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`)
}

function ownedPath(root: string, file: string): string | null {
  try {
    const candidate = resolve(root, file)
    if (!existsSync(candidate)) return null
    const path = realpathSync(candidate)
    return inside(realpathSync(root), path) ? path : null
  } catch {
    return null
  }
}

export function repositoryFile(root: string, file: string): string | null {
  const path = ownedPath(root, file)
  if (!path) return null
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf8') : null
  } catch {
    return null
  }
}

export function repositoryEntries(root: string, dir: string): string[] {
  const path = ownedPath(root, dir)
  if (!path) return []
  try {
    return readdirSync(path).sort()
  } catch {
    return []
  }
}
