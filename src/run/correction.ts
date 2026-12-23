// A client refuses anything but plain wl calls. A refused look at the repository or a refused project
// check changed nothing, so the turn goes on. For other harmless calls the run explains the rule once,
// and only what is left needs a person.
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** Refused looks and checks a turn may have before it is ended: by then the model is not learning the rule. */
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

// Stands for a project check in a chain. No shell command can be written like this.
const CHECK = '\0check'
// Package managers run the test script under two names. They are the same command, and wl detects the
// long one while people and models write the short one. bun is out: its bun test is another runner.
const TEST_SCRIPT = /^(npm|pnpm|yarn) (?:run )?test$/

/**
 * The command with each project check replaced by a mark. A check can be a chain itself, so it is
 * found before the chain is split, and only where it is a whole call: one that merely begins like a
 * check is another command.
 */
function markChecks(command: string, checks: readonly string[]): string {
  const texts = checks.flatMap((check) => {
    const [, manager] = TEST_SCRIPT.exec(check.trim()) ?? []
    return manager ? [`${manager} test`, `${manager} run test`] : [check.trim()]
  })
  return texts
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((marked, text) => {
      const exact = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return marked.replace(
        new RegExp(
          `(^|[;|&\\n])(\\s*)${exact}(?=\\s*(?:$|[;|&\\n]|2>&1|[12&]?>\\s*/dev/null))`,
          'g',
        ),
        `$1$2${CHECK}`,
      )
    }, command)
}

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
 * What a refused command that changes nothing asked for: a project check, or a look from a closed
 * list. Either may be alone, chained with the other or chained with wl. No permission changes, so a
 * wrong answer here never runs anything.
 */
export function harmless(
  command: string,
  checks: readonly string[] = [],
): 'look' | 'check' | undefined {
  const looks = (call: string) => LOOKS.some((look) => look.test(call))
  const calls = callsIn(markChecks(command, checks)) ?? []
  if (!calls.every((call) => call === CHECK || looks(call) || WL.test(call))) return
  if (calls.includes(CHECK)) return 'check'
  return calls.some(looks) ? 'look' : undefined
}

/** Whether a refused command deserves one corrected turn: a chain around a plain wl call. */
export function correctable(command: string): boolean {
  if (/(?:^|[;|&]\s*)git\b/.test(command.trim())) return harmless(command) !== undefined
  return (
    harmless(command) !== undefined ||
    (/(?:^|[;|&]\s*)wl\s/.test(command.trim()) && /[;|&]/.test(command))
  )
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

/** The last one is for a review that said what it found without recording it. */
export type Correction = 'command' | 'check' | 'read' | 'review'

export function correctionText(kind: Correction, spec: string, slug: string) {
  const alone = 'Run each wl command on its own.'
  if (kind === 'read')
    return `The client refused to read outside this step's checkout. The repository is the current directory and the spec is at ${spec}: read every file by its relative path. ${alone}`
  if (kind === 'check')
    return `The client refused a project check: only plain wl commands run in this step. Run wl check --for ${slug} instead. It runs every check of the project and every criterion command, and records the result. ${alone}`
  if (kind === 'review')
    return `The review has to be recorded, and it is not finished. Record each finding with wl review finding, then run wl review finish, as the instructions say. ${alone}`
  return `The client refused the last command: only plain wl commands run in this step, and others such as git, ls or cat do not. The spec is at ${spec} and the source files are in the current directory; list and read them with your file tools. ${alone}`
}
