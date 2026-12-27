// Thin wrapper over node:util parseArgs that turns parse errors into usage errors with a hint.
import { type ParseArgsConfig, parseArgs } from 'node:util'
import { usageError } from './errors.js'
import { didYouMean } from './suggest.js'

/**
 * Read the options of a command. An unknown or incomplete one is a usage error with the right way
 * to write it, and with the option that was probably meant.
 */
export function parse<T extends NonNullable<ParseArgsConfig['options']>>(
  args: string[],
  options: T,
  usage: string,
  allowPositionals = false,
) {
  try {
    return parseArgs({ args, options, allowPositionals, strict: true })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const typed =
      (error as NodeJS.ErrnoException).code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
        ? /'(--[^' ]+)'/.exec(reason)?.[1]
        : undefined
    const names = [...Object.keys(options), 'help'].map((name) => `--${name}`)
    const meant = typed && didYouMean(typed, names)
    // What it takes goes with the error, so that a test can compare it with what the help explains.
    throw Object.assign(
      usageError(meant ? `Unknown option ${typed}. ${meant}` : reason, usage),
      typed ? { accepted: Object.keys(options) } : {},
    )
  }
}
