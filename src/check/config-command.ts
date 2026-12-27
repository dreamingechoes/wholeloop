// wl config: declare checks and set preferences without writing JSON by hand (#27, #56). They stay
// with the person unless the repository shares a .wholeloop/config.json (#463). Every preference
// has a default, and only what differs from it is stored.
import { rmSync } from 'node:fs'
import { ANGLE_NAME, angleFolder } from '../angles/files.js'
import { requireGuides } from '../guides/command.js'
import { hostChoice } from '../hosts/index.js'
import { clientDeclarations, clientKey, clientModulePath } from '../install/extensions.js'
import { APPLY } from '../integrations/apply.js'
import {
  bindingFor,
  bindingsIn,
  effectiveBindings,
  FILE_POINTS,
  withBinding,
} from '../integrations/bindings.js'
import { applyRecipe, DETECT, detectRecipeCommand } from '../integrations/command.js'
import { toolArguments } from '../integrations/tool-value.js'
import { isMetricBinding } from '../metrics/bindings.js'
import { branchName } from '../plan/naming.js'
import { angleFiles, angleProblem } from '../review/angle-files.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { APPROVAL_DEFAULT, USER_CONFIG } from '../rules/order.js'
import { resolveChoices, reviewMode, verifyResearchOn } from '../run/choice.js'
import {
  angleSourceLines,
  angleSources,
  checkSourceLine,
  checkSourceOf,
  reviewSourceLine,
  reviewSourceOf,
  stepSourceLine,
  stepSourceName,
  stepSources,
} from '../run/choice-lines.js'
import { anglePlan, fallbackClient } from '../run/clients.js'
import { ownTerminal } from '../run/guard.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot, validBranchName } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireCheckout, requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig, writeUserConfig } from '../state/store.js'
import { templateDocument, templateSetting } from '../templates/choice.js'
import { setupCommand } from './chosen.js'
import {
  CONFIG_PATH,
  type Config,
  configFile,
  configSource,
  configTarget,
  configuredChecks,
  missingChecks,
  PROJECT_CONFIG,
  readConfig,
  readProjectConfig,
  readSharedConfig,
  readTarget,
  targetName,
  unsharedConfig,
  withCheck,
  workspaceSetting,
  writeTarget,
} from './config.js'
import {
  angleSetting,
  angleSettings,
  isPersonal,
  ownSettings,
  RUN_SETTINGS,
  SETTING_KEYS,
  SETTING_MOMENTS,
  SETTINGS,
  settingIn,
  settingValues,
  signalSetting,
  withSetting,
} from './settings.js'

const ADD_CHECK = 'wl config add-check <name> "<command>" [--replace] [--shared] [--json]'
const SET = `wl config set <${SETTING_KEYS.join('|')}> <value> [--user | --shared] [--json]`
const SET_CLIENT = 'wl config set client.<id> <path> [--json]'
const SET_ANGLE =
  'wl config set review.<angle>.<client|model|minimum> <value> [--user | --shared] [--json]'
const SET_SIGNAL =
  'wl config set signals.<source>.<when|ignore|urgent|per-day> <value> [--user | --shared] [--json]'
const SHOW = 'wl config show [--all] [--json]'
const COPY = 'wl config copy-checks [--for <slug>] [--json]'
const BIND = `wl config bind <point> <channel> ["<source>"] [--args '<json>'] [--value '<path|re:pattern>'] [--fields '<json>'] [--change "<template>"] [--about "<what for>"] [--repeatable] [--user | --shared] [--json]`
const PERSONAL = 'wl config personal [--json]'

function current(root: string, read = readConfig): Config | null {
  try {
    const config = read(root)
    configuredChecks(config)
    bindingsIn(config)
    return config
  } catch (error) {
    throw new CliError(
      error instanceof Error ? error.message : String(error),
      EXIT.refused,
      `ask the person to fix ${CONFIG_PATH}.`,
    )
  }
}

function show(
  io: Io,
  root: string | null,
  config: Config | null,
  json: boolean | undefined,
  all = false,
): number {
  const resolved = root ? repositoryPreferences(root, io.env, config) : null
  const user = readUserConfig(storeRoot(io.env))
  const personal = root ? readProjectConfig(root) : null
  const file = root ? targetName(configTarget(root)) : CONFIG_PATH
  const host = root ? hostChoice(root) : null
  const settings: {
    key: string
    value: string | number
    source: 'file' | 'default'
    sourceFile?: string
  }[] = settingValues(config).map((setting) => {
    // Only this command chooses a workspace through its environment, so it is not a setting.
    if (setting.key === 'workspace' && root && setting.source === 'default') {
      const value = String(user?.workspace ?? '')
      return value === workspaceSetting(root)
        ? { ...setting, value, source: 'file' as const, sourceFile: USER_CONFIG }
        : { ...setting, sourceFile: undefined }
    }
    // How a person's terminal looks, and what runs there, is never a choice of the repository.
    if (isPersonal(setting.key)) {
      const value = settingIn(user, setting.key)
      return value === undefined
        ? { ...setting, value: SETTINGS[setting.key].default, source: 'default' as const }
        : { ...setting, value, source: 'file' as const, sourceFile: USER_CONFIG }
    }
    const own =
      root && personal?.[setting.key] !== undefined && setting.source === 'file'
        ? configSource(root, setting.key)
        : CONFIG_PATH
    const sourceFile = own === CONFIG_PATH ? undefined : own
    if (setting.key === 'host' && host) return { ...setting, value: host.id, sourceFile }
    const chosen =
      setting.key === 'branch'
        ? resolved?.branch
        : setting.key === 'approvals'
          ? resolved?.approvals
          : RUN_SETTINGS.includes(setting.key) &&
              config?.[setting.key] === undefined &&
              user &&
              ['string', 'number'].includes(typeof user[setting.key])
            ? { file: USER_CONFIG, value: String(user[setting.key]) }
            : undefined
    return chosen && chosen.file !== CONFIG_PATH && chosen.file !== APPROVAL_DEFAULT
      ? { ...setting, value: chosen.value, source: 'file' as const, sourceFile: chosen.file }
      : { ...setting, sourceFile }
  })
  settings.push(
    ...clientDeclarations(readUserConfig(storeRoot(io.env))).map(({ id, value }) => ({
      key: `client.${id}`,
      value: String(value),
      source: 'file' as const,
      sourceFile: USER_CONFIG,
    })),
  )
  // Only the angles and the sources that somebody chose for have a setting of their own.
  const own = ownSettings(config)
  settings.push(
    ...own.map(({ key, value }) => {
      const from = root ? configSource(root, key) : CONFIG_PATH
      return {
        key,
        value,
        source: 'file' as const,
        ...(from === CONFIG_PATH ? {} : { sourceFile: from }),
      }
    }),
    ...ownSettings(user)
      .filter(({ key }) => !own.some((setting) => setting.key === key))
      .map((setting) => ({ ...setting, source: 'file' as const, sourceFile: USER_CONFIG })),
  )
  const checks = configuredChecks(config) ?? []
  const bindings = effectiveBindings(storeRoot(io.env), config)
  const unbound = FILE_POINTS.filter(
    (point) => !bindings.some((binding) => binding.point === point),
  )
  // Shown next to the settings, as detected checks are: what a new worktree would run (#158).
  const found = setupCommand(config, root)
  const setup = found && { command: found.command, source: found.source }
  const choices = resolveChoices({
    repository: config,
    user,
    fallback: fallbackClient(io.env),
  })
  const headless = stepSources(choices)
  const mode = reviewMode(config, user)
  const review = reviewSourceOf(choices, mode === 'on')
  const ownAngles = [...angleSettings(config), ...angleSettings(user)].some(
    ({ key }) => angleSetting(key)?.kind === 'review',
  )
  const plan =
    mode === 'angles' || all || ownAngles ? anglePlan(root, storeRoot(io.env), io.env) : null
  const angles = plan && angleSources(plan)
  const research = checkSourceOf(choices, verifyResearchOn(config, user))
  if (json) {
    // Consumers of config@1 still see the original metric fields and channel values.
    const metrics = bindings.filter(isMetricBinding)
    const integrations = bindings.filter((binding) => !isMetricBinding(binding))
    printJson(io, 'wholeloop/config@1', {
      file,
      settings,
      checks,
      setup,
      ...(metrics.length ? { bindings: metrics } : {}),
      ...(integrations.length ? { integrations } : {}),
      ...(unbound.length ? { unbound } : {}),
      headless,
      ...(review ? { headlessReview: review } : {}),
      ...(angles ? { reviewAngles: angles.angles, reviewRefuter: angles.refuter } : {}),
      ...(research ? { researchCheck: research } : {}),
    })
    return EXIT.ok
  }
  const line = ({ key, value, source, sourceFile }: (typeof settings)[number], width: number) =>
    `  ${key.padEnd(width)}  ${value === '' ? 'unset' : value}  (${source === 'default' ? 'default' : sourceFile === USER_CONFIG ? 'your settings for every repository' : (sourceFile ?? CONFIG_PATH)})`
  const widthOf = (shown: typeof settings) => Math.max(...shown.map(({ key }) => key.length))
  const changed = settings.filter(({ source }) => source === 'file')
  const same = settings.length - changed.length
  const width = widthOf(settings)
  io.out(
    [
      ...(all
        ? [
            `Settings (${file}):`,
            ...SETTING_MOMENTS.flatMap(({ title, keys }) => [
              title,
              ...settings
                .filter(
                  ({ key }) =>
                    (keys as readonly string[]).includes(key) ||
                    // A client module of the person has no moment of its own.
                    (keys.includes('workspace') && clientKey(key) !== null) ||
                    (keys.includes('run-review') && angleSetting(key)?.kind === 'review') ||
                    (keys.includes('research-angles') && angleSetting(key)?.kind === 'research') ||
                    (keys.includes('plan-angles') && angleSetting(key)?.kind === 'plan') ||
                    (keys.includes('signals-action') && signalSetting(key) !== null),
                )
                .map((setting) => line(setting, width)),
            ]),
          ]
        : [
            'Changed',
            ...(changed.length
              ? changed.map((setting) => line(setting, widthOf(changed)))
              : ['  Nothing.']),
            `${same} settings keep their default. wl config show --all lists them.`,
            '',
          ]),
      ...headless.map((source) => `Headless ${stepSourceName(source)}: ${stepSourceLine(source)}.`),
      ...(review ? [`Headless review: ${reviewSourceLine(review)}.`] : []),
      ...(angles ? angleSourceLines(angles) : []),
      ...(plan?.problems ?? []),
      ...(research ? [`Check of a brief: ${checkSourceLine(research)}.`] : []),
      setup
        ? `Setup for a new worktree: ${setup.command}${setup.source === 'declared' ? '' : `, detected from ${setup.source}`}.`
        : 'Setup for a new worktree: none.',
      checks.length
        ? `Checks:\n${checks.map((check) => `  ${check.name}: ${check.command}`).join('\n')}`
        : 'Checks: detected from the project; declare them with wl config add-check.',
      ...(bindings.length || (all && unbound.length)
        ? [
            'Bindings:',
            ...bindings.map(
              ({ point, channel, source, change, value, about, repeatable }) =>
                `  ${point}: ${channel}${source ? ` · ${source}` : ''}${value ? ` · selects ${value}` : ''}${change ? ` · prepares ${change}` : ''}${about ? ` · for ${about}` : ''}${repeatable ? ' · can run again' : ''}`,
            ),
            ...(all ? unbound.map((point) => `  ${point}: unbound`) : []),
          ]
        : []),
    ].join('\n'),
  )
  return EXIT.ok
}

function bind(args: string[], io: Io): number {
  const {
    values,
    positionals: [point, channel, source = '', ...extra],
  } = parse(
    args,
    {
      json: { type: 'boolean' },
      user: { type: 'boolean' },
      shared: { type: 'boolean' },
      args: { type: 'string' },
      value: { type: 'string' },
      change: { type: 'string' },
      fields: { type: 'string' },
      about: { type: 'string' },
      repeatable: { type: 'boolean' },
    },
    BIND,
    true,
  )
  if (!point || !channel || extra.length)
    throw usageError('Name the point, channel and source.', BIND)
  if (channel === 'command' && values.args !== undefined)
    throw usageError('--args belongs to the tool channel.', BIND)
  if (values.fields !== undefined && values.args === undefined)
    throw usageError('--fields belongs to the tool channel, with --args and --value.', BIND)
  const value = channel === 'command' ? values.value : undefined
  const tool =
    channel !== 'command' && (values.args !== undefined || values.value !== undefined)
      ? {
          args: values.args ?? '',
          value: values.value ?? '',
          ...(values.fields === undefined
            ? {}
            : { fields: (toolArguments(values.fields) ?? { '': '' }) as Record<string, string> }),
        }
      : undefined
  const binding = bindingFor(
    ...([point, channel, source, tool, values.change, value, values.about] as const),
    values.repeatable,
  )
  if (typeof binding === 'string') throw usageError(binding, BIND)
  if (values.user && values.shared) throw usageError('Choose --user or --shared.', BIND)
  if (values.user) {
    const store = storeRoot(io.env)
    const user = readUserConfig(store)
    bindingsIn(user)
    writeUserConfig(store, withBinding(user, binding))
    const root = repoRoot(io.cwd)
    return show(io, root, root ? current(root) : null, values.json)
  }
  const root = requireCheckout(io.cwd)
  const target = configTarget(root, values.shared)
  const layer = current(root, () => readTarget(root, target))
  writeTarget(root, target, withBinding(layer, binding))
  return show(io, root, current(root), values.json)
}

async function addCheck(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { replace: { type: 'boolean' }, shared: { type: 'boolean' }, json: { type: 'boolean' } },
    ADD_CHECK,
    true,
  )
  const [name, command, ...extra] = positionals
  if (!name || command === undefined || extra.length)
    throw usageError('Name the check and quote its command.', ADD_CHECK)
  const root = requireCheckout(io.cwd)
  const target = configTarget(root, values.shared)
  const layer = current(root, () => readTarget(root, target))
  const result = withCheck(layer, { name, command }, values.replace === true)
  if ('problem' in result)
    throw new CliError(result.problem, EXIT.refused, `run it as ${ADD_CHECK}`)
  writeTarget(root, target, result.config)
  const file = targetName(target)
  const checks = configuredChecks(result.config) ?? []
  if (values.json) {
    printJson(io, 'wholeloop/config@1', { file, checks })
    return EXIT.ok
  }
  io.out(
    [
      `Checks in ${file}:`,
      ...checks.map((check) => `  ${check.name}: ${check.command}`),
      target === 'project'
        ? 'Only you have them. Add --shared to write them for everyone who uses this repository.'
        : requireRoot(io.cwd) === root
          ? 'wl build start commits this file on its own before the build when it is the only change.'
          : 'The worktree config is part of the build.',
    ].join('\n'),
  )
  return EXIT.ok
}

async function set(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json: { type: 'boolean' }, user: { type: 'boolean' }, shared: { type: 'boolean' } },
    SET,
    true,
  )
  const [key, value, ...extra] = positionals
  if (!key || value === undefined || extra.length)
    throw usageError('Name the setting and its value.', SET)
  if (values.user && values.shared) throw usageError('Choose --user or --shared.', SET)
  // It is about the person and not about a repository, so it works anywhere and is never shared.
  if (isPersonal(key)) {
    if (values.shared) throw usageError(`${key} is a personal setting, so nobody shares it.`, SET)
    const root = repoRoot(io.cwd)
    const store = storeRoot(io.env)
    const result = withSetting(readUserConfig(store), key, value)
    if ('problem' in result)
      throw new CliError(
        result.problem,
        EXIT.refused,
        key === 'terminal'
          ? 'run it as wl config set terminal rich|plain'
          : `run it as wl config set ${key} <program>,<program>`,
      )
    // Whoever is on that list could otherwise take itself off it.
    if (key === 'agent-programs') {
      const kept = String(settingIn(result.config, key) ?? '').split(',')
      const before = String(settingIn(readUserConfig(store), key) ?? 'none').split(',')
      if (before.some((name) => name !== 'none' && !kept.includes(name)))
        ownTerminal(io, 'agent-programs stays as it was')
    }
    writeUserConfig(store, result.config)
    return show(io, root, root ? current(root) : null, values.json)
  }
  const id = clientKey(key)
  if (id !== null) {
    const root = repoRoot(io.cwd)
    const repository = root ? current(root) : null
    let file: string
    try {
      file = clientModulePath(id, value, io.cwd)
    } catch (error) {
      throw new CliError(
        (error as Error).message,
        EXIT.refused,
        'give the path to a trusted client module.',
      )
    }
    const store = storeRoot(io.env)
    writeUserConfig(store, { ...readUserConfig(store), [key]: file })
    return show(io, root, repository, values.json)
  }
  const root = requireCheckout(io.cwd)
  const repository = current(root)
  const preference = key === 'branch' || key === 'approvals'
  if (
    values.user &&
    !preference &&
    !RUN_SETTINGS.includes(key) &&
    !angleSetting(key) &&
    !signalSetting(key)
  )
    throw usageError(
      `--user is available for branch, approvals, ${RUN_SETTINGS.slice(0, -1).join(', ')} and ${RUN_SETTINGS.at(-1)}.`,
      SET,
    )
  if (preference) {
    const resolved = repositoryPreferences(root, io.env, repository)[key]
    if (
      resolved &&
      resolved.file !== USER_CONFIG &&
      resolved.file !== APPROVAL_DEFAULT &&
      (values.user || ![CONFIG_PATH, PROJECT_CONFIG].includes(resolved.file))
    )
      throw new CliError(
        `${key} is set by ${resolved.file}.`,
        EXIT.refused,
        `ask the person to change the rule in ${resolved.file}.`,
      )
  }
  const store = storeRoot(io.env)
  const signal = signalSetting(key)
  if (
    signal &&
    !effectiveBindings(store, repository).some(({ point }) => point === `signals.${signal.source}`)
  )
    throw new CliError(
      `There is no source of signals named ${signal.source}.`,
      EXIT.refused,
      `bind it first with wl config bind signals.${signal.source} command "<command>".`,
    )
  const target = configTarget(root, values.shared, key)
  const layer = values.user ? readUserConfig(store) : readTarget(root, target)
  const document = templateDocument(key)
  const result = withSetting(
    layer,
    key,
    document && value.trim()
      ? templateSetting(root, io.cwd, document, value.trim(), values.user ? 'user' : target)
      : value,
  )
  if ('problem' in result)
    throw new CliError(
      result.problem,
      EXIT.refused,
      signal
        ? `run it as ${SET_SIGNAL}, with a rule such as "people >= 5 or count >= 50"`
        : result.meant
          ? 'run it again with the right name. wl config show --all lists every setting.'
          : `run it as ${SET}, where ${SETTING_KEYS.map((name) => `${name} is ${SETTINGS[name].help}`).join('; ')}`,
    )
  const named =
    key === 'review-angles' || key === 'plan-angles' ? String(result.config[key]).split(',') : []
  const setting = angleSetting(key)
  // The angles of a research are named with each question, so any name can be right.
  if (setting?.kind === 'research' && !ANGLE_NAME.test(setting.angle))
    throw usageError('Name the angle in lowercase words joined by hyphens.', SET)
  const single = setting && setting.kind !== 'research' ? setting.angle : undefined
  if (named.length || single) {
    const kind = key === 'plan-angles' || setting?.kind === 'plan' ? 'plan' : 'review'
    const files = angleFiles(root, io.env, undefined, kind)
    for (const angle of single ? [single] : named) {
      const problem = angleProblem(files, angle)
      if (problem)
        throw new CliError(
          problem,
          EXIT.refused,
          `run it again with one that wl review angles${kind === 'plan' ? ' --plan' : ''} lists.`,
        )
      if (!values.user && target === 'shared' && files.angles.get(angle)?.source === 'user')
        throw new CliError(
          `Only you have the angle ${angle}, so it would not work for anyone else.`,
          EXIT.refused,
          `share its file in ${angleFolder(kind)}/, or add --user to keep the setting for yourself.`,
        )
    }
  }
  if (key === 'guides')
    requireGuides(root, io, String(result.config.guides), values.user ? 'user' : target)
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
  if (values.user) writeUserConfig(store, result.config)
  else writeTarget(root, target, result.config)
  return show(io, root, current(root), values.json)
}

/** Moves settings nobody shared yet out of the checkout, at the person's request (#463). */
function personal(args: string[], io: Io): number {
  const { values } = parse(args, { json: { type: 'boolean' } }, PERSONAL)
  const root = requireRoot(io.cwd)
  const shared = current(root, readSharedConfig)
  if (!shared)
    throw new CliError(`There is no ${CONFIG_PATH} here.`, EXIT.refused, 'wl config show')
  if (!unsharedConfig(root))
    throw new CliError(
      `${CONFIG_PATH} is committed, so the repository shares it.`,
      EXIT.refused,
      'change it with wl config set, or remove it in a commit of its own.',
    )
  writeTarget(root, 'project', { ...readProjectConfig(root), ...shared })
  rmSync(configFile(root))
  return show(io, root, current(root), values.json)
}

async function copyChecks(args: string[], io: Io): Promise<number> {
  const { values } = parse(args, { for: { type: 'string' }, json: { type: 'boolean' } }, COPY)
  const root = requireRoot(io.cwd)
  const work = values.for
    ? (await import('../build/context.js')).loadRun(io, values.for, COPY).work
    : requireCheckout(io.cwd)
  if (root === work)
    throw new CliError(
      'There is no build worktree here.',
      EXIT.refused,
      'run wl config copy-checks inside the worktree or name the build with --for.',
    )
  const local = current(work)
  const added = missingChecks(current(root), local)
  const checks = [...(configuredChecks(local) ?? []), ...added]
  if (added.length) writeTarget(work, 'shared', { ...current(work, readSharedConfig), checks })
  if (values.json) printJson(io, 'wholeloop/config@1', { file: CONFIG_PATH, checks })
  else
    io.out(
      added.length
        ? `Copied checks into the worktree: ${added.map(({ name }) => name).join(', ')}.`
        : 'The worktree already has those checks.',
    )
  return EXIT.ok
}

export const configCommand: Command = {
  summary: 'Declare the checks and set the preferences for this repository',
  usage: [
    ADD_CHECK,
    SET,
    SET_ANGLE,
    SET_SIGNAL,
    SET_CLIENT,
    SHOW,
    PERSONAL,
    COPY,
    BIND,
    APPLY,
    DETECT,
  ],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'add-check') return addCheck(rest, io)
    if (sub === 'set') return set(rest, io)
    if (sub === 'bind') return bind(rest, io)
    if (sub === 'apply') return applyRecipe(rest, io)
    if (sub === 'detect') return detectRecipeCommand(rest, io)
    if (sub === 'copy-checks') return copyChecks(rest, io)
    if (sub === 'personal') return personal(rest, io)
    if (sub === 'show') {
      const { values } = parse(rest, { all: { type: 'boolean' }, json: { type: 'boolean' } }, SHOW)
      const root = requireCheckout(io.cwd)
      return show(io, root, current(root), values.json, values.all)
    }
    throw usageError(
      'Choose add-check, set, show, personal, copy-checks, bind, apply or detect.',
      [
        ADD_CHECK,
        SET,
        SET_ANGLE,
        SET_SIGNAL,
        SET_CLIENT,
        SHOW,
        PERSONAL,
        COPY,
        BIND,
        APPLY,
        DETECT,
      ].join(' | '),
    )
  },
}
