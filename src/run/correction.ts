// A client refuses anything but plain wl calls. A refused look at the repository, project check or start
// of the app changed nothing, so the turn goes on. For other harmless calls the run explains the rule
// once, and only what is left needs a person.
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { ProjectCommands } from './project-commands.js'

/** Refused looks, checks and starts of the app a turn may have before it is ended: by then the model is not learning the rule. */
export const MAX_LOOKS = 5

// Git has commands that only read, and others that also write or open a program with some options. A
// closed list fails by stopping for a person, where a list of what writes would fail by hiding it.
const GIT = String.raw`^git(?:\s+(?:--no-pager|-C\s+[^\s-]\S*))*\s+`
const LOOKS = [
  new RegExp(String.raw`${GIT}(?:status|log|diff|show)(?=\s|$)(?!.*\s--output\b)`),
  new RegExp(String.raw`${GIT}(?:ls-files|ls-tree|rev-parse|blame)(?=\s|$)`),
  // -O opens the files it finds in a program. It can be joined to other options, and Git also takes
  // the start of its long name.
  new RegExp(String.raw`${GIT}grep(?=\s|$)(?!.*\s-(?:\w*O|-op))`),
  new RegExp(String.raw`${GIT}branch\s+--show-current$`),
  /^find(?=\s|$)(?!.*\s-(?:delete|exec|ok|fprint|fls))/,
  /^tree(?=\s|$)(?!.*\s-\w*o)/,
  /^rg(?=\s|$)(?!.*\s--(?:pre|hostname-bin)\b)/,
  /^(?:ls|pwd|cat|head|tail|wc|grep|echo)(?=\s|$)/,
]
const WL = /^wl\s/
// Discarding output is harmless. Any other redirection or a substitution is not.
const DISCARDED = /\s*(?:2>&1|[12&]?>\s*\/dev\/null)(?=[\s;|&]|$)/g
const WRITES = /[<>`]|\$\(/

// Stand for a project check and a start of the app in a chain. No shell command can be written like this.
const CHECK = '\0check'
const APP = '\0app'
// Models choose a port of their own. A value that could run something else is not matched.
const VARIABLES = `(?:[A-Za-z_]\\w*=(?:[\\w.,:/@%+-]*|"[^"$\`\\\\]*"|'[^']*')[ \\t]+)*`

// Package managers run the test script under two names. They are the same command, and wl detects the
// long one while people and models write the short one. bun is out: its bun test is another runner.
const TEST_SCRIPT = /^(npm|pnpm|yarn) (?:run )?test$/

/** The command with a mark where the text is a whole call: one that merely begins like it is another. */
function markCall(command: string, text: string, mark: string, before = ''): string {
  const exact = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return command.replace(
    new RegExp(
      `(^|[;|&\\n])(\\s*)${before}${exact}(?=\\s*(?:$|[;|&\\n]|2>&1|[12&]?>\\s*/dev/null))`,
      'g',
    ),
    `$1$2${mark}`,
  )
}

/** Mark what wl check does. A check or an app can be a chain itself, so it is found before the split. */
function markProject(command: string, { checks, app }: ProjectCommands): string {
  const texts = checks.flatMap((check) => {
    const [, manager] = TEST_SCRIPT.exec(check.trim()) ?? []
    return manager ? [`${manager} test`, `${manager} run test`] : [check.trim()]
  })
  const marked = texts
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((rest, text) => markCall(rest, text, CHECK), command)
  return app ? markCall(marked, app, APP, VARIABLES) : marked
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
 * What a refused command that changes nothing asked for: a project check, a start of the app, or a
 * look from a closed list. Each may be alone, chained with the others or chained with wl. No
 * permission changes, so a wrong answer here never runs anything.
 */
export function harmless(
  command: string,
  project: ProjectCommands = { checks: [] },
): 'look' | 'check' | 'app' | undefined {
  const looks = (call: string) => LOOKS.some((look) => look.test(call))
  const calls = callsIn(markProject(command, project)) ?? []
  if (!calls.every((call) => call === CHECK || call === APP || looks(call) || WL.test(call))) return
  if (calls.includes(CHECK)) return 'check'
  if (calls.includes(APP)) return 'app'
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

/**
 * A review has a rule of its own for the app, whose checks already ran, and for saying what it found
 * without recording it.
 */
export type Correction = 'command' | 'check' | 'app' | 'read' | 'reviewed app' | 'review'

export function correctionText(kind: Correction, spec: string, slug: string) {
  const alone = 'Run each wl command on its own.'
  if (kind === 'read')
    return `The client refused to read outside this step's checkout. The repository is the current directory and the spec is at ${spec}: read every file by its relative path. ${alone}`
  if (kind === 'check')
    return `The client refused a project check: only plain wl commands run in this step. Run wl check --for ${slug} instead. It runs every check of the project and every criterion command, and records the result. ${alone}`
  if (kind === 'app')
    return `The client refused to start the app: only plain wl commands run in this step. Run wl check --for ${slug} instead. It starts the app for the criteria that need it, stops it afterwards and records the result. ${alone}`
  if (kind === 'reviewed app')
    return `The client refused to start the app: only plain wl commands run in this step. The checks already ran on this commit, with the app for the criteria that need it. Read the change instead, record each finding and finish the review. ${alone}`
  if (kind === 'review')
    return `The review has to be recorded, and it is not finished. Record each finding with wl review finding, then run wl review finish, as the instructions say. ${alone}`
  return `The client refused the last command: only plain wl commands run in this step, and others such as git, ls or cat do not. The spec is at ${spec} and the source files are in the current directory; list and read them with your file tools. ${alone}`
}
