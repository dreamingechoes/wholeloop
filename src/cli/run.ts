// Dispatches argv to a command and turns failures into the documented exit codes.
import { withClientModules } from '../../adapters/registry.js'
import { loadClientModules } from '../install/extensions.js'
import { guardHeadless, recordHeadlessRefusal } from '../run/guard.js'
import { withLocationEnv } from '../state/location.js'
import { setEventSession } from '../state/store.js'
import { VERSION } from '../version.js'
import { COMMANDS, type Command } from './commands.js'
import { CliError, EXIT, formatError } from './errors.js'
import type { Io } from './io.js'
import { printJson } from './output.js'
import { detectSession } from './session.js'

export function helpText(): string {
  const names = Object.keys(COMMANDS).sort()
  const width = Math.max(8, ...names.map((name) => name.length))
  const lines = [
    'wl: take an idea to a reviewed pull request with a coding agent.',
    '',
    'Usage: wl <command> [options]',
    '',
    'Commands:',
    ...names.map((name) => `  ${name.padEnd(width)}  ${COMMANDS[name]?.summary ?? ''}`),
    '',
    'Options:',
    `  ${'--help'.padEnd(width)}  Show this help`,
    `  ${'--version'.padEnd(width)}  Show the version`,
  ]
  return lines.join('\n')
}

export function commandHelp(name: string, command: Command): string {
  return [
    `wl ${name}: ${command.summary}`,
    '',
    'Usage:',
    ...command.usage.map((form) => `  ${form}`),
  ].join('\n')
}

export async function run(argv: string[], io: Io): Promise<number> {
  const [first, ...rest] = argv
  if (first === undefined || first === '--help' || first === '-h' || first === 'help') {
    io.out(helpText())
    return EXIT.ok
  }
  if (first === '--version' || first === '-v') {
    io.out(VERSION)
    return EXIT.ok
  }
  const command = COMMANDS[first]
  if (!command) {
    io.err(`Unknown command "${first}". Run wl --help.`)
    return EXIT.usage
  }
  // Anything after -- is an argument, so a commit message or idea that reads --help stays one.
  const options = rest.includes('--') ? rest.slice(0, rest.indexOf('--')) : rest
  if (options.includes('--help') || options.includes('-h')) {
    io.out(commandHelp(first, command))
    return EXIT.ok
  }
  const loading = loadClientModules(io.env)
  const modules = loading instanceof Promise ? await loading : loading
  const scope = <T>(run: () => T) => withClientModules(modules, () => withLocationEnv(io.env, run))
  return scope(async () => {
    try {
      setEventSession(detectSession(io.env))
      guardHeadless(first, rest, io)
      return await command.run(rest, io)
    } catch (error) {
      if (error instanceof CliError) {
        if (error.code === EXIT.refused) recordHeadlessRefusal(io, error)
        // With --json a caller reads one object from stdout, so refusals come the same way.
        if (rest.includes('--json'))
          printJson(io, 'wholeloop/error@1', {
            code: error.code,
            message: error.message,
            next: error.next,
          })
        else io.err(formatError(error))
        return error.code
      }
      io.err(`Unexpected failure: ${error instanceof Error ? error.message : String(error)}`)
      return EXIT.unexpected
    }
  })
}
