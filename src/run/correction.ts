// A client refuses anything but plain wl calls. When what it refused could not have changed
// anything, the run explains the rule once instead of stopping for a person with nothing to review.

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

export const correctionText = (spec: string) =>
  `The client refused the last command: only plain wl commands run in this step, and git is not one of them. The spec is at ${spec} and the source files are in the current directory; read them with your file tools. Run each wl command on its own.`
