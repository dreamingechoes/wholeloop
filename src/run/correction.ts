// A client refuses anything but plain wl calls. A refused look at the repository changed nothing, so
// the turn goes on. For other harmless calls the run explains the rule once, and only what is left
// needs a person.
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** Refused looks a turn may have before it is ended: by then the model is not learning the rule. */
export const MAX_LOOKS = 5

const LOOKS = [
  /^git(?:\s+(?:--no-pager|-C\s+[^\s-]\S*))*\s+(?:status|log|diff|show)(?=\s|$)(?!.*\s--output\b)/,
  /^find(?=\s|$)(?!.*\s-(?:delete|exec|ok|fprint|fls))/,
  /^tree(?=\s|$)(?!.*\s-\w*o)/,
  /^rg(?=\s|$)(?!.*\s--(?:pre|hostname-bin)\b)/,
  /^(?:ls|pwd|cat|head|tail|wc|grep|echo)(?=\s|$)/,
]
const WL = /^wl\s/
// Discarding output is harmless. Any other redirection or a substitution is not.
const DISCARDED = /\s*(?:2>&1|[12&]?>\s*\/dev\/null)(?=[\s;|&]|$)/g
const WRITES = /[<>`]|\$\(/

/** The calls of a chain, or null when it writes to a file or runs something inside another call. */
function callsIn(command: string): string[] | null {
  // What is quoted separates nothing, but a substitution still runs inside double quotes.
  const plain = command
    .replace(/'[^']*'/g, (text) => text.replace(/[;|&<>\n`$]/g, '_'))
    .replace(/"[^"]*"/g, (text) => text.replace(/[;|&<>\n]/g, '_'))
    .replace(DISCARDED, '')
  if (WRITES.test(plain)) return null
  return plain
    .split(/[;|&\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * Whether a refused command only looks: calls from a closed list, alone, chained with each other or
 * with wl. No permission changes, so a wrong answer here never runs anything.
 */
export function onlyLooks(command: string): boolean {
  const looks = (call: string) => LOOKS.some((look) => look.test(call))
  const calls = callsIn(command) ?? []
  return calls.some(looks) && calls.every((call) => looks(call) || WL.test(call))
}

/** Whether a refused command deserves one corrected turn: a chain around a plain wl call. */
export function correctable(command: string): boolean {
  if (/(?:^|[;|&]\s*)git\b/.test(command.trim())) return onlyLooks(command)
  return onlyLooks(command) || (/(?:^|[;|&]\s*)wl\s/.test(command.trim()) && /[;|&]/.test(command))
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
    : `The client refused the last command: only plain wl commands run in this step, and others such as git, ls or cat do not. The spec is at ${spec} and the source files are in the current directory; list and read them with your file tools. Run each wl command on its own.`
