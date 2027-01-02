// A client refuses anything but plain wl calls. A refused look at the repository, project check, start
// of the app or commit changed nothing, so the turn goes on. For other harmless calls the run explains the rule
// once, and only what is left needs a person.
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { ProjectCommands } from './project-commands.js'
import { markScripts, SCRIPT } from './scripts.js'
import { SETTLE } from './settle.js'

/** What a turn may be refused and go on. At this number it is ended: the model is not learning the rule. */
export const MAX_LOOKS = 5

// Git has commands that only read, and others that also write or open a program with some options. A
// closed list fails by stopping for a person, where a list of what writes would fail by hiding it.
const GIT = String.raw`^git(?:\s+(?:--no-pager|-C\s+[^\s-]\S*))*\s+`
const LOOKS = [
  new RegExp(String.raw`${GIT}(?:status|log|diff|show)(?=\s|$)(?!.*\s--output\b)`),
  new RegExp(String.raw`${GIT}(?:ls-files|ls-tree|rev-parse|blame|check-ignore)(?=\s|$)`),
  // -O opens the files it finds in a program. It can be joined to other options, and Git also takes
  // the start of its long name.
  new RegExp(String.raw`${GIT}grep(?=\s|$)(?!.*\s-(?:\w*O|-op))`),
  new RegExp(String.raw`${GIT}branch\s+--show-current$`),
  // What it finds can go to another look, and to nothing else.
  /^find(?=\s|$)(?!.*\s-(?:delete|exec(?!\s+(?:cat|echo|grep|head|ls|tail|wc)\s)|ok|fprint|fls))/,
  /^tree(?=\s|$)(?!.*\s-\w*o)/,
  /^rg(?=\s|$)(?!.*\s--(?:pre|hostname-bin)\b)/,
  /^(?:ls|pwd|cat|head|tail|wc|grep|echo)(?=\s|$)/,
  // Models try the expression of a criterion on a line of text. These can only print what they get.
  /^(?:printf|cut|tr|jq)(?=\s|$)/,
  /^sort(?=\s|$)(?!.*\s["']?-(?:\w*o|-o|-co))/,
  // A second name is the file that it writes.
  /^uniq(?:\s+-\S+)*(?:\s+[^\s-]\S*)?$/,
  // sed and awk have a language that can write and run, so only its plainest forms are here.
  /^sed(?:\s+-[nErsz]+)*(?:\s+-e)?\s+(['"])(?:[\d$]+(?:,[\d$]+)?)?(?:[pdq]|s(.)(?:\\.|(?!\2).)*\2(?:\\.|(?!\2).)*\2[gpiI\d]*)\1(?:\s+[^\s-]\S*)*$/,
  /^awk(?:\s+-F\s*(?:'[^']*'|"[^"]*"|\S+))?\s+'(?!.*(?:system|getline))[^'_]*'(?:\s+[^\s-]\S*)*$/,
  // They say where a program is, without running it.
  /^(?:command\s+-v|which|type)\s+\S/,
  // Any program answers this and ends. Another word after it could ask for something else.
  /^[A-Za-z][\w.+-]*\s+--version$/,
]
// Only wl commits, so a model that tries it has skipped a step and asks nothing of the person. What
// rewrites a commit or skips the hooks is another matter, also with the short names that Git takes.
const COMMITS = [
  new RegExp(String.raw`${GIT}add(?=\s|$)`),
  new RegExp(String.raw`${GIT}commit(?=\s|$)(?!.*\s(?:--am\w*|--no-v\w*|-[aeiopqsvz]*n))`),
]
// A model that looked for wl can call it by its whole path, which no permission of a client knows.
const WL = /^(?:[^\s=]*\/)?wl\s/
const BY_PATH = /^[^\s=;|&]*\/wl\s[^;|&]*$/
// Models go to a folder before they read it or run a script there. On its own it is not worth a turn.
const FOLDER = /^cd\s+[^\s-]\S*$/
// Discarding output is harmless. Any other redirection or a substitution is not.
const DISCARDED = /\s*(?:2>&1|[12&]?>\s*\/dev\/null)(?=[\s;|&]|$)/g
const WRITES = /[<>`]|\$\(/
// Read from left to right, so an apostrophe inside double quotes opens nothing.
const QUOTED = /\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g
// Models read several files with one loop. Only its calls can do something, and each one is judged like
// any other. A word that begins with a dash could give a call an option that it does not show.
const LOOP = /^for\s+\w+\s+in(?:\s+(?!["']?-)\S+)+$/
const CONDITION = /^(?:(?:if|elif)\s+)?\[.*\]$/
const CLOSES = /^(?:done|fi|esac|else|\})$/
// The files of a loop can come from other calls, such as the ones that Git knows.
const LISTED = /(?<=\bfor\s+\w+\s+in\s+)\$\(([^()`]*)\)(?=\s*[;\n])/g
// A name for a folder, which the next calls use. Some names change what the shell runs, and a value with
// a dash could be an option.
const NAMES =
  /^(?!(?:PATH|IFS|ENV|HOME|PAGER|\w*_\w*)=)[A-Za-z]\w*=(?!["']?-)(?:"[^"]*"|'[^']*'|[^\s"'])*$/

// Stand for a project check, a start of the app and a message in a chain. No shell command can be
// written like this.
const CHECK = '\0check'
const APP = '\0app'
const MESSAGE = '\0message'
const EDIT = '\0edit'
// A model can write a file with the shell before it uses its editor. Only a whole file, with a text
// that the shell runs nothing of, in a place under the current folder.
const PLACE = String.raw`(?<path>[\w@+][\w./@+-]*|\.[\w@+-][\w./@+-]*|\./[\w./@+-]+)`
const WRITTEN = new RegExp(
  String.raw`(?<=^|[;&\n][ \t]*)cat[ \t]*(?:>>?[ \t]*${PLACE}[ \t]*)?<<-?[ \t]*(?<quote>['"]?)(?<name>\w+)\k<quote>[ \t]*(?:>>?[ \t]*${PLACE.replace('path', 'after')})?[ \t]*\n(?<text>(?:[\s\S]*?\n)?)[ \t]*\k<name>(?=[ \t]*(?:\n|$))`,
  'g',
)
// A message of several lines is a heredoc, on its own or inside the substitution that passes it to -m.
const HEREDOC = /<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n(?:([\s\S]*?)\n)?[ \t]*\2(?=[ \t]*(?:\n|$))/g
const PASSED_MESSAGE = new RegExp(`"\\$\\(\\s*cat\\s+${MESSAGE}\\s*\\)"`, 'g')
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

/** The call inside a piece of a loop, a condition or a choice, or nothing when it only has their words. */
function withoutGrammar(piece: string, chooses: boolean): string {
  const own = piece.replace(/^(?:(?:do|then|else|\{)\s+)+/, '')
  if ([LOOP, CONDITION, CLOSES, NAMES].some((words) => words.test(own))) return ''
  const call = own.replace(/^case\s+\S+\s+in(?:\s+|$)/, '')
  // Only a choice has a name and a parenthesis before its calls.
  return chooses ? call.replace(/^\(?[^\s()]+\)(?:\s+|$)/, '') : call
}

const isLook = (call: string) => LOOKS.some((look) => look.test(call))

/** The calls of a chain, or null when it writes to a file or runs something inside another call. */
function callsIn(command: string): string[] | null {
  // What is quoted separates nothing, but a substitution still runs inside double quotes.
  const plain = command
    .replace(QUOTED, (text) => {
      if (text === '\\\n') return ' '
      // awk names its fields with a dollar, which has to be told from what separates its commands.
      if (text.startsWith("'")) return text.replace(/[;|&<>\n`()]/g, '_').replace(/\$/g, 'S')
      return text.replace(/\\[\s\S]/g, '__').replace(/[;|&<>\n]/g, '_')
    })
    .replace(DISCARDED, '')
    .replace(LISTED, (whole, calls: string) =>
      calls.split(/[;|&\n]+/).every((call) => isLook(call.trim())) ? 'files' : whole,
    )
  if (WRITES.test(plain)) return null
  const chooses = /(?:^|[\s;])case\s/.test(plain)
  return plain
    .split(/[;|&\n]+/)
    .map((part) => withoutGrammar(part.trim(), chooses))
    .filter(Boolean)
}

/** Put a mark where a heredoc gives a text to a command, unless the shell would run part of it. */
const markMessages = (command: string) =>
  command
    .replace(HEREDOC, (whole, quote: string, _name, rest: string, text = '') =>
      !quote && /`|\$\(/.test(text) ? whole : `${MESSAGE}${rest}`,
    )
    .replace(PASSED_MESSAGE, MESSAGE)

/** Put a mark where a call only writes one file of this folder. Anything else stays as it was. */
const markEdits = (command: string) =>
  command.replace(WRITTEN, (whole: string, ...found: unknown[]) => {
    const { path, after, quote, text = '' } = found.at(-1) as Record<string, string | undefined>
    const place = path ?? after
    const runs = !quote && /`|\$\(/.test(text)
    return place && !(path && after) && !place.split('/').includes('..') && !runs ? EDIT : whole
  })

/** Whether a call is a try to commit. The words of its message are not options. */
const commits = (call: string) => COMMITS.some((commit) => commit.test(call.replace(QUOTED, '_')))

/**
 * What a refused command that changes nothing asked for: a commit, a project check, a start of the
 * app, to write a file of its own folder, or a look from a closed list. Each may be alone, chained with the others or chained with wl.
 * No permission changes, so a wrong answer here never runs anything. With nobody there it can also be
 * a script that the model wrote in the command.
 */
export function harmless(
  command: string,
  project: ProjectCommands = { checks: [] },
  alone = false,
): 'look' | 'check' | 'app' | 'commit' | 'script' | 'edit' | undefined {
  // Only a commit may take a heredoc: anything else would do something with its text.
  const looks = (call: string) => !call.includes(MESSAGE) && isLook(call)
  // A check of the project can be a script too, and wl check is what runs it.
  const own = markProject(markEdits(command), project)
  const marked = alone ? markScripts(own) : own
  const calls = callsIn(markMessages(marked)) ?? []
  const script = calls.includes(SCRIPT)
  // From another folder a check, a commit or a written file is not the one of this checkout. A look is.
  if (!script && calls.some((call) => FOLDER.test(call)))
    return calls.some(looks) && calls.every((call) => FOLDER.test(call) || looks(call))
      ? 'look'
      : undefined
  const known = (call: string) =>
    call === CHECK ||
    call === APP ||
    call === EDIT ||
    commits(call) ||
    looks(call) ||
    WL.test(call) ||
    (script && (call === SCRIPT || FOLDER.test(call)))
  if (!calls.every(known)) return
  if (calls.some(commits)) return 'commit'
  if (calls.includes(CHECK)) return 'check'
  if (calls.includes(APP)) return 'app'
  if (script) return 'script'
  if (calls.includes(EDIT)) return 'edit'
  return calls.some(looks) ? 'look' : undefined
}

/** Whether a refused command deserves one corrected turn: wl by its path, or a chain around a plain call of it. */
export function correctable(command: string): boolean {
  if (/(?:^|[;|&]\s*)git\b/.test(command.trim())) return harmless(command) !== undefined
  return (
    harmless(command) !== undefined ||
    BY_PATH.test(command.trim()) ||
    (/(?:^|[;|&]\s*)(?:[^\s=;|&]*\/)?wl\s/.test(command.trim()) && /[;|&]/.test(command))
  )
}

const within = (folder: string, path: string) => {
  const inside = relative(folder, path)
  return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

/** Whether a refused read or search was outside the step's own checkout, which has all it needs. */
export const strayRead = (path: string, work: string) => !within(work, resolve(work, path))

/**
 * A review has a rule of its own for the app, whose checks already ran, and for saying what it found
 * without recording it.
 */
export type Correction =
  | 'command'
  | 'check'
  | 'app'
  | 'commit'
  | 'script'
  | 'build script'
  | 'edit'
  | 'question'
  | 'build question'
  | 'checked commit'
  | 'read'
  | 'reviewed app'
  | 'review'

/**
 * What a turn is told after its client refused something that needs nobody. It names the command of
 * `wl` to use instead.
 */
export function correctionText(kind: Correction, spec: string, slug: string) {
  const alone = 'Run each wl command on its own. Call it wl, without its folder.'
  if (kind === 'read')
    return `The client refused to read outside this step's checkout. The repository is the current directory and the spec is at ${spec}: read every file by its relative path. ${alone}`
  if (kind === 'check')
    return `The client refused a project check: only plain wl commands run in this step. Run wl check --for ${slug} instead. It runs every check of the project and every criterion command, and records the result. ${alone}`
  if (kind === 'app')
    return `The client refused to start the app: only plain wl commands run in this step. Run wl check --for ${slug} instead. It starts the app for the criteria that need it, stops it afterwards and records the result. ${alone}`
  if (kind === 'script')
    return `The client refused a script: only plain wl commands run in this step, and nobody will allow it. Go on without it, and do not look for another way to run it. The spec is at ${spec} and the source files are in the current directory; read them with your file tools. ${alone}`
  if (kind === 'build script')
    return `The client refused a script: only plain wl commands run in this step, and nobody will allow it. Go on without it, and do not look for another way to run it. Read and edit the files with your file tools, and run wl check --for ${slug}, which runs every check of the project and every criterion command. ${alone}`
  if (kind === 'edit')
    return `The client refused to write a file with the shell: only plain wl commands run in this step. Nothing was written. Create and change each file with your file tools, and then go on with the instructions. ${alone}`
  if (kind === 'question')
    return `Nobody will answer a question in this run, and no criterion can wait for the person. ${SETTLE} Then run wl plan check ${slug} and go on with the instructions. ${alone}`
  if (kind === 'build question')
    return `Nobody will answer a question in this run. Take the reading that keeps to the spec and changes the least, and go on until wl check --for ${slug} passes. Name the choice in the --why of the commit. ${alone}`
  if (kind === 'commit')
    return `The client refused a commit: wl makes it, with exactly what passed the checks. Run wl check --for ${slug} instead. When it passes, run wl build finish ${slug} and follow what it says. ${alone}`
  if (kind === 'checked commit')
    return `The client refused a commit: wl makes it, with exactly what passed the checks. These files already passed. Run wl build finish ${slug} instead and follow what it says. ${alone}`
  if (kind === 'reviewed app')
    return `The client refused to start the app: only plain wl commands run in this step. The checks already ran on this commit, with the app for the criteria that need it. Read the change instead, record each finding and finish the review. ${alone}`
  if (kind === 'review')
    return `The review has to be recorded, and it is not finished. Record each finding with wl review finding, then run wl review finish, as the instructions say. ${alone}`
  return `The client refused the last command: only plain wl commands run in this step, and others such as git, ls or cat do not. The spec is at ${spec} and the source files are in the current directory; list and read them with your file tools. ${alone}`
}
