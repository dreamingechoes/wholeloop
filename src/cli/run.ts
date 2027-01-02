// Dispatches argv to a command and turns failures into the documented exit codes.
import { withClientModules } from '../../adapters/registry.js'
import { detectSession, sandboxNote } from '../agent/session.js'
import { loadClientModules } from '../install/extensions.js'
import { guardHeadless, recordHeadlessRefusal } from '../run/guard.js'
import { forgetAncestors } from '../shared/ancestry.js'
import { usageOf } from '../shared/command.js'
import { CliError, EXIT, formatError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import { commandHelp } from '../shared/help.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { closest, didYouMean, formsOf } from '../shared/suggest.js'
import { storeRoot, withLocationEnv } from '../state/location.js'
import { endLeft, keepStarted, leftLine, listRunning } from '../state/running.js'
import { setEventSession } from '../state/store.js'
import { probeWrite, writeRefusal } from '../state/writable.js'
import { laterRefusal, laterVersion } from '../state/written-by.js'
import { VERSION } from '../version.js'
import { aim } from './aim.js'
import { COMMANDS, MOMENTS, RECORDING, STARTING } from './commands.js'
import { here } from './here.js'
import { isRich, richIo } from './terminal.js'

/** The help of `wl`, with the commands in the order in which they are used. */
export function helpText(): string {
  const names = MOMENTS.flatMap(({ commands }) => commands)
  const width = Math.max(...names.map((name) => name.length))
  return [
    'wl: take an idea to a reviewed pull request with a coding agent.',
    '',
    'Usage: wl <command> [options]',
    ...MOMENTS.flatMap(({ title, commands }) => [
      '',
      `${title}:`,
      ...commands.map((name) => `  ${name.padEnd(width)}  ${COMMANDS[name]?.summary ?? ''}`),
    ]),
    '',
    'Options:',
    `  ${'--help'.padEnd(width)}  Show this help, or the forms of one command after its name`,
    `  ${'--version'.padEnd(width)}  Show the version`,
    '',
    'Before a command, as wl view writes them:',
    `  ${'--in'.padEnd(width)}  The project where it acts`,
    `  ${'--seen'.padEnd(width)}  What you had seen of a change. It does nothing if it went on`,
  ].join('\n')
}

/**
 * Run a command and return its exit code. It does not throw: every failure is told with what to do
 * next.
 */
export async function run(given: string[], outside: Io): Promise<number> {
  let aimed: ReturnType<typeof aim>
  try {
    aimed = aim(given, outside)
  } catch (error) {
    return report(error instanceof CliError ? error : storeRefusal(error, outside), given, outside)
  }
  const { argv, io: plain } = aimed
  if (!isRich(argv, plain)) return dispatch(argv, plain)
  const { io, close } = richIo(plain)
  try {
    // Someone who types only wl in a repository wants to know where they are.
    return await dispatch(argv, io, !argv.length && repoRoot(io.cwd) !== null)
  } finally {
    close()
  }
}

function report(failure: CliError, rest: readonly string[], io: Io): number {
  // With --json a caller reads one object from stdout, so refusals come the same way.
  if (rest.includes('--json'))
    printJson(io, 'wholeloop/error@1', {
      code: failure.code,
      message: failure.message,
      next: failure.next,
    })
  // A fault of wl has no next step that is worth a line of its own.
  else io.err(failure.code === EXIT.unexpected ? failure.message : formatError(failure))
  return failure.code
}

function unknownCommand(name: string): CliError {
  const [meant, other] = closest(name, Object.keys(COMMANDS))
  const either = other ? `wl ${meant} or wl ${other}` : `wl ${meant}`
  return new CliError(
    [`Unknown command "${name}".`, didYouMean(name, Object.keys(COMMANDS))]
      .filter(Boolean)
      .join(' '),
    EXIT.usage,
    `run ${meant ? `${either}, or ` : ''}wl --help to see every command.`,
  )
}

/** The error of a command that did not know the first word after its name, with the one it meant. */
function unknownForm(
  error: CliError,
  command: string,
  word: string | undefined,
  usage: readonly string[],
): CliError | null {
  const forms = formsOf(usage)
  if (error.code !== EXIT.usage || !word || word.startsWith('-') || forms.includes(word))
    return null
  const meant = didYouMean(word, forms)
  return (meant &&
    new CliError(
      `Unknown form "${word}" of wl ${command}. ${meant}`,
      EXIT.usage,
      `wl ${command} --help shows every form.`,
    )) as CliError | null
}

function storeRefusal(error: unknown, io: Io): CliError {
  return (
    writeRefusal(error, io.env, sandboxNote(io.env)) ??
    new CliError(
      `Unexpected failure: ${error instanceof Error ? error.message : String(error)}`,
      EXIT.unexpected,
      'show the person this message.',
    )
  )
}

async function dispatch(argv: string[], io: Io, atHome = false): Promise<number> {
  forgetAncestors()
  const [first = '', ...rest] = argv
  if (!atHome && ['', '--help', '-h', 'help'].includes(first)) {
    io.out(helpText())
    return EXIT.ok
  }
  if (first === '--version' || first === '-v') {
    io.out(VERSION)
    return EXIT.ok
  }
  const command = atHome ? here : COMMANDS[first]
  if (!command) return report(unknownCommand(first), rest, io)
  // Anything after -- is an argument, so a commit message or idea that reads --help stays one.
  const options = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest
  if (options.includes('--help') || options.includes('-h')) {
    io.out(commandHelp(first, command, options))
    return EXIT.ok
  }
  const loading = loadClientModules(io.env)
  const modules = loading instanceof Promise ? await loading : loading
  const scope = <T>(run: () => T) => withClientModules(modules, () => withLocationEnv(io.env, run))
  return scope(async () => {
    try {
      setEventSession(detectSession(io.env))
      const records = !atHome && RECORDING.has(first)
      // Before the limits of a turn, which are read from the records that this one may not understand.
      const later = records && laterRefusal(storeRoot(io.env))
      if (later) throw later
      guardHeadless(first, rest, io, usageOf(command))
      const store = storeRoot(io.env)
      if (records) probeWrite(store)
      // Before any new work, because what an earlier wl left can hold a port or a file that it needs.
      // Nothing is waited for without it, because almost no command finds something.
      if ((records || (!atHome && STARTING.has(first))) && listRunning(store).length)
        for (const left of await endLeft(store, io.env)) if (left.first) io.err(leftLine(left))
      return await keepStarted({ store, env: io.env, cwd: io.cwd }, () =>
        command.run(rest, io, run),
      )
    } catch (error) {
      // A refusal of its own is recorded in the store, unless it is the store that cannot be written.
      if (
        error instanceof CliError &&
        error.code === EXIT.refused &&
        !laterVersion(storeRoot(io.env))
      )
        recordHeadlessRefusal(io, error, first, rest)
      const failure = error instanceof CliError ? error : storeRefusal(error, io)
      return report(unknownForm(failure, first, rest[0], usageOf(command)) ?? failure, rest, io)
    }
  })
}
