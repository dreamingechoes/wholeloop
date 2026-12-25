// Apply is an explicit write. Detect and doctor only describe candidates and what revealed them.
import { requireCheckout } from '../check/command.js'
import {
  appSettings,
  type Config,
  type ConfigTarget,
  configTarget,
  readConfig,
  readTarget,
  targetName,
  writeTarget,
} from '../check/config.js'
import { detectAppStart } from '../check/detect.js'
import { detectTestPaths } from '../check/test-paths.js'
import { parse } from '../cli/args.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { adapterContext } from '../install/context.js'
import { repoRoot } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig, writeUserConfig } from '../state/store.js'
import { detectedLine, detectTemplates } from '../templates/choice.js'
import { type Binding, bindingsIn, resolveBindings, withBinding } from './bindings.js'
import {
  detectRecipes,
  missingVariables,
  proposalLine,
  type Recipe,
  recipeFor,
  recipeSourceLine,
  valueArgs,
  withValues,
} from './recipes.js'

export const APPLY =
  'wl config apply <recipe> [--value <name>=<text>]... [--user | --shared] [--json]'
export const DETECT = 'wl config detect [--json]'

/** Keeps the bindings that exist, including an explicit none. Changing one is for config bind. */
export function withRecipe(
  config: Config | null,
  existing: readonly Binding[],
  name: string,
  recipe: { bindings: Binding[] },
) {
  const occupied = new Map(existing.map((binding) => [binding.point, binding]))
  const added: Binding[] = []
  const kept: Binding[] = []
  let next = config
  for (const binding of recipe.bindings) {
    const known = occupied.get(binding.point)
    if (known) kept.push(known)
    else {
      const chosen = /^run\./.test(binding.point) ? { ...binding, recipe: name } : binding
      next = withBinding(next, chosen)
      added.push(chosen)
    }
  }
  return { config: next, added, kept }
}

/** The bindings with what the person gave. A recipe without values takes none. */
export function filled(name: string, recipe: Recipe, given: readonly string[]): Binding[] {
  const values: Record<string, string> = {}
  for (const entry of given) {
    const [key = '', ...text] = entry.split('=')
    if (!(key in recipe.values))
      throw usageError(
        Object.keys(recipe.values).length
          ? `${name} asks for ${Object.keys(recipe.values).join(', ')}, and not for ${key}.`
          : `${name} asks for no value.`,
        APPLY,
      )
    values[key] = text.join('=').trim()
  }
  if (Object.keys(recipe.values).some((key) => !values[key]))
    throw new CliError(
      `The recipe ${name} needs ${Object.entries(recipe.values)
        .filter(([key]) => !values[key])
        .map(([key, help]) => `${key}, ${help}`)
        .join('; ')}.`,
      EXIT.refused,
      `wl config apply ${name}${valueArgs(recipe)}`,
    )
  return recipe.bindings.flatMap((binding) => {
    const { point, source, change, ...rest } = binding
    const named = point.replace(/\{\{([a-z0-9-]+)\}\}/g, (_, key: string) => values[key] ?? '')
    try {
      return bindingsIn({
        bindings: {
          [named]: {
            ...rest,
            source: withValues(source, values),
            ...(change === undefined ? {} : { change: withValues(change, values) }),
          },
        },
      })
    } catch (error) {
      throw usageError((error as Error).message, APPLY)
    }
  })
}

export function applyRecipe(args: string[], io: Io): number {
  const {
    values,
    positionals: [name, ...extra],
  } = parse(
    args,
    {
      value: { type: 'string', multiple: true },
      user: { type: 'boolean' },
      shared: { type: 'boolean' },
      json: { type: 'boolean' },
    },
    APPLY,
    true,
  )
  if (!name || extra.length) throw usageError('Name one recipe.', APPLY)
  const root = values.user ? repoRoot(io.cwd) : requireCheckout(io.cwd)
  const store = storeRoot(io.env)
  const repo = root ? readConfig(root) : null
  if (values.user && values.shared) throw usageError('Choose --user or --shared.', APPLY)
  const target: ConfigTarget = root ? configTarget(root, values.shared) : 'shared'
  let config = values.user ? readUserConfig(store) : root ? readTarget(root, target) : null
  let recipe: ReturnType<typeof recipeFor>
  try {
    recipe = recipeFor(root, store, name)
  } catch (error) {
    throw new CliError((error as Error).message, EXIT.refused, 'ask the person to fix the recipe.')
  }
  if (!recipe)
    throw new CliError(
      `Unknown recipe ${name}.`,
      EXIT.refused,
      'run wl config detect for matching recipes.',
    )
  const result = withRecipe(config, [...bindingsIn(repo), ...bindingsIn(config)], name, {
    bindings: filled(name, recipe, values.value ?? []),
  })
  const { added, kept } = result
  config = result.config
  if (added.length && config) {
    if (values.user) writeUserConfig(store, config)
    else if (root) writeTarget(root, target, config)
  }
  const scope = values.user ? 'user' : 'repository'
  if (values.json) printJson(io, 'wholeloop/config-apply@1', { recipe: name, scope, added, kept })
  else
    io.out(
      [
        `Recipe ${name} (${values.user ? 'per-user config.json' : targetName(target)}).`,
        ...added.map(({ point, channel }) => `Added ${point} (${channel}).`),
        ...kept.map(({ point, channel }) => `Kept ${point} (${channel}).`),
        ...(recipe.note && added.length ? [recipe.note] : []),
        ...missingVariables(recipe, io.env).map(
          (one) => `Missing in this environment: ${one.name}, ${one.help}.`,
        ),
      ].join('\n'),
    )
  return EXIT.ok
}

export function detectRecipeCommand(args: string[], io: Io): number {
  const { values } = parse(args, { json: { type: 'boolean' } }, DETECT)
  const root = requireCheckout(io.cwd)
  const ctx = { ...adapterContext(io), root }
  const detected = detectRecipes(ctx, resolveBindings(root, storeRoot(io.env)))
  const testPaths = detectTestPaths(root)
  // A declared app is never re-proposed; a broken config is reported by wl check.
  let declared = true
  try {
    declared = appSettings(readConfig(root)) !== null
  } catch {}
  const appStart = declared ? null : detectAppStart(root)
  const documents = detectTemplates(root, io.env)
  if (values.json)
    printJson(io, 'wholeloop/config-detect@1', {
      ...detected,
      testPaths,
      ...(appStart ? { appStart } : {}),
      ...(documents.length ? { templates: documents } : {}),
    })
  else
    io.out(
      [
        ...detected.recipeCatalog.map(recipeSourceLine),
        ...detected.mcp.map(({ client, server }) => `${client} MCP ${server}`),
        ...detected.cli.map((cli) => `${cli} on PATH`),
        ...detected.dependencies.map(({ name, file }) => `${name} in ${file}`),
        ...(testPaths.length
          ? [
              `Test paths: ${testPaths.join(', ')}. Use wl config set test-paths "${testPaths.join(',')}" to adopt them.`,
            ]
          : []),
        ...(appStart
          ? [
              `App: ${appStart}. If it serves the app on $PORT, use wl config set app-start "${appStart}" to check criteria against the running change.`,
            ]
          : []),
        ...documents.map(detectedLine),
        ...(detected.proposals.length
          ? detected.proposals.map(proposalLine)
          : ['No recipe matches an unbound point.']),
      ].join('\n'),
    )
  return EXIT.ok
}
