// Thin wrapper over node:util parseArgs that turns parse errors into usage errors with a hint.
import { type ParseArgsConfig, parseArgs } from 'node:util'
import { usageError } from './errors.js'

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
    throw usageError(reason, usage)
  }
}
