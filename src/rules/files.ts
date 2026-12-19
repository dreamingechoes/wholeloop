// The inventory reads repository files only, including when a project uses symlinks for rules.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export function inside(root: string, file: string): boolean {
  const path = relative(root, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`)
}

// Dependency documentation is not guidance, even if an entry point links to it or a symlink does.
const DEPENDENCIES = new Set([
  'node_modules',
  'vendor',
  'bower_components',
  '.venv',
  'venv',
  'pods',
  '.pnpm',
])
export const dependencyPath = (file: string) =>
  file.split(sep).some((part) => DEPENDENCIES.has(part.toLowerCase()))

function ownedPath(root: string, file: string): string | null {
  try {
    const candidate = resolve(root, file)
    if (dependencyPath(relative(root, candidate)) || !existsSync(candidate)) return null
    const path = realpathSync(candidate)
    const realRoot = realpathSync(root)
    return inside(realRoot, path) && !dependencyPath(relative(realRoot, path)) ? path : null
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
