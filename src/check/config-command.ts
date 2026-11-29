// wl config add-check: declare a check in .wholeloop/config.json without writing JSON by hand (#27).
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { requireRoot } from './command.js'
import { CONFIG_PATH, configuredChecks, readConfig, withCheck, writeConfig } from './config.js'

const USAGE = 'wl config add-check <name> "<command>" [--replace] [--json]'

export const configCommand: Command = {
  summary: 'Declare the checks that prove a change works',
  usage: [USAGE],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub !== 'add-check') throw usageError('Choose add-check.', USAGE)
    const { values, positionals } = parse(
      rest,
      { replace: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    const [name, command, ...extra] = positionals
    if (!name || command === undefined || extra.length)
      throw usageError('Name the check and quote its command.', USAGE)
    const root = requireRoot(io.cwd)
    let current: ReturnType<typeof readConfig>
    try {
      current = readConfig(root)
      configuredChecks(current)
    } catch (error) {
      throw new CliError(
        error instanceof Error ? error.message : String(error),
        EXIT.refused,
        `ask the person to fix ${CONFIG_PATH}.`,
      )
    }
    const result = withCheck(current, { name, command }, values.replace === true)
    if ('problem' in result) throw new CliError(result.problem, EXIT.refused, `run it as ${USAGE}`)
    writeConfig(root, result.config)
    const checks = configuredChecks(result.config) ?? []
    if (values.json) {
      printJson(io, 'wholeloop/config@1', { file: CONFIG_PATH, checks })
      return EXIT.ok
    }
    io.out(
      [
        `Checks in ${CONFIG_PATH}:`,
        ...checks.map((check) => `  ${check.name}: ${check.command}`),
        'wl build start commits this file on its own before the build when it is the only change.',
      ].join('\n'),
    )
    return EXIT.ok
  },
}
