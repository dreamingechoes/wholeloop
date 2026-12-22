// A client refuses anything but plain wl calls. When what it refused could not have changed
// anything, the run explains the rule once instead of stopping for a person with nothing to review.
import { isAbsolute, relative, resolve, sep } from 'node:path'

const INSPECTION = /^git(?:\s+(?:--no-pager|-C\s+[^\s-]\S*))*\s+(?:status|log|diff|show)(?=\s|$)/
// Discarding output is harmless. Any other redirection, substitution or output file is not.
const DISCARDED = /\s*(?:2>&1|[12&]?>\s*\/dev\/null)(?=[\s;|&]|$)/g
const WRITES = /[<>`]|\$\(|\s--output\b/

/**
 * Whether a refused command deserves one corrected turn: Git inspections alone or chained with each
 * other or with wl, or a chain around a plain wl call. No permission changes, so a wrong answer
 * here costs a turn and never runs anything.
 */
export function correctable(command: string): boolean {
  const parts = command
    .replace(DISCARDED, '')
    .split(/[;|&\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.some((part) => /^git\b/.test(part)))
    return parts.every(
      (part) => !WRITES.test(part) && (INSPECTION.test(part) || /^wl\s/.test(part)),
    )
  return /(?:^|[;|&]\s*)wl\s/.test(command.trim()) && /[;|&]/.test(command)
}

const within = (folder: string, path: string) => {
  const inside = relative(folder, path)
  return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

/** Whether a refused read named a file of the main checkout, which the step has in its own. */
export function strayRead(path: string, { root, work }: { root: string; work: string }): boolean {
  const target = resolve(work, path)
  return within(root, target) && !within(work, target)
}

export type Correction = 'command' | 'read'

export const correctionText = (kind: Correction, spec: string) =>
  kind === 'read'
    ? `The client refused to read outside this step's checkout. The repository is the current directory and the spec is at ${spec}: read every file by its relative path. Run each wl command on its own.`
    : `The client refused the last command: only plain wl commands run in this step, and git is not one of them. The spec is at ${spec} and the source files are in the current directory; read them with your file tools. Run each wl command on its own.`
