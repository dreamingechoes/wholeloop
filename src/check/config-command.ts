// wl config: declare checks and set preferences in .wholeloop/config.json without writing JSON by
// hand (#27, #56). Every preference has a default; a repository only stores what it changes.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { bindingFor, metricBindings, withBinding } from '../metrics/bindings.js'
import { branchName } from '../plan/naming.js'
import { validBranchName } from '../shared/git.js'
import { requireRoot } from './command.js'
import {
  CONFIG_PATH,
  type Config,
  configuredChecks,
  readConfig,
  SETTING_KEYS,
  SETTINGS,
  settingValues,
  setupCommand,
  withCheck,
  withSetting,
  writeConfig,
} from './config.js'

const ADD_CHECK = 'wl config add-check <name> "<command>" [--replace] [--json]'
const SET = `wl config set <${SETTING_KEYS.join('|')}> <value> [--json]`
const SHOW = 'wl config show [--json]'
const BIND = 'wl config bind metric.<name> command|person "<command or source>" [--json]'

function current(root: string): Config | null {
  try {
    const config = readConfig(root)
    configuredChecks(config)
    metricBindings(config)
    return config
  } catch (error) {
    throw new CliError(
      error instanceof Error ? error.message : String(error),
      EXIT.refused,
      `ask the person to fix ${CONFIG_PATH}.`,
    )
  }
}

function show(io: Io, root: string, config: Config | null, json: boolean | undefined): number {
  const settings = settingValues(config)
  const checks = configuredChecks(config) ?? []
  const bindings = metricBindings(config)
  // Shown next to the settings, as detected checks are: what a new worktree would run (#158).
  const setup = setupCommand(config, (file) => existsSync(join(root, file)))
  if (json) {
    printJson(io, 'wholeloop/config@1', {
      file: CONFIG_PATH,
      settings,
      checks,
      setup,
      ...(bindings.length ? { bindings } : {}),
    })
    return EXIT.ok
  }
  const width = Math.max(...SETTING_KEYS.map((key) => key.length))
  io.out(
    [
      `Settings (${CONFIG_PATH}):`,
      ...settings.map(
        ({ key, value, source }) =>
          `  ${key.padEnd(width)}  ${value === '' ? 'unset' : value}${source === 'default' ? '  (default)' : ''}`,
      ),
      setup
        ? `Setup for a new worktree: ${setup.command}${setup.source === 'declared' ? '' : `, detected from ${setup.source}`}.`
        : 'Setup for a new worktree: none.',
      checks.length
        ? `Checks:\n${checks.map((check) => `  ${check.name}: ${check.command}`).join('\n')}`
        : 'Checks: detected from the project; declare them with wl config add-check.',
      ...(bindings.length
        ? [
            'Bindings:',
            ...bindings.map(({ point, channel, source }) => `  ${point}: ${channel} · ${source}`),
          ]
        : []),
    ].join('\n'),
  )
  return EXIT.ok
}

function bind(args: string[], io: Io): number {
  const {
    values,
    positionals: [point, channel, source, ...extra],
  } = parse(args, { json: { type: 'boolean' } }, BIND, true)
  if (!point || !channel || source === undefined || extra.length)
    throw usageError('Name the point, channel and source.', BIND)
  const binding = bindingFor(point, channel, source)
  if (typeof binding === 'string') throw usageError(binding, BIND)
  const root = requireRoot(io.cwd)
  const config = withBinding(current(root), binding)
  writeConfig(root, config)
  return show(io, root, config, values.json)
}

async function addCheck(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { replace: { type: 'boolean' }, json: { type: 'boolean' } },
    ADD_CHECK,
    true,
  )
  const [name, command, ...extra] = positionals
  if (!name || command === undefined || extra.length)
    throw usageError('Name the check and quote its command.', ADD_CHECK)
  const root = requireRoot(io.cwd)
  const result = withCheck(current(root), { name, command }, values.replace === true)
  if ('problem' in result)
    throw new CliError(result.problem, EXIT.refused, `run it as ${ADD_CHECK}`)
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
}

async function set(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, SET, true)
  const [key, value, ...extra] = positionals
  if (!key || value === undefined || extra.length)
    throw usageError('Name the setting and its value.', SET)
  const root = requireRoot(io.cwd)
  const result = withSetting(current(root), key, value)
  if ('problem' in result)
    throw new CliError(
      result.problem,
      EXIT.refused,
      `run it as ${SET}, where ${SETTING_KEYS.map((name) => `${name} is ${SETTINGS[name].help}`).join('; ')}`,
    )
  // A pattern can only be judged by git, on the names it produces, with and without an issue.
  if (key === 'branch')
    for (const issue of [42, null]) {
      const name = branchName(value, { slug: 'example-work', type: 'feat', issue })
      if (!validBranchName(root, name))
        throw new CliError(
          `The pattern gives "${name}", which git does not accept as a branch name.`,
          EXIT.refused,
          `run it as ${SET} with a pattern such as {type}/{issue}-{slug}`,
        )
    }
  writeConfig(root, result.config)
  return show(io, root, result.config, values.json)
}

export const configCommand: Command = {
  summary: 'Declare the checks and set the preferences for this repository',
  usage: [ADD_CHECK, SET, SHOW, BIND],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'add-check') return addCheck(rest, io)
    if (sub === 'set') return set(rest, io)
    if (sub === 'bind') return bind(rest, io)
    if (sub === 'show') {
      const { values } = parse(rest, { json: { type: 'boolean' } }, SHOW)
      const root = requireRoot(io.cwd)
      return show(io, root, current(root), values.json)
    }
    throw usageError(
      'Choose add-check, set, show or bind.',
      [ADD_CHECK, SET, SHOW, BIND].join(' | '),
    )
  },
}
