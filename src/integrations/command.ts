// Apply is an explicit write. Detect and doctor only describe candidates and what revealed them.

import { appSettings } from '../check/chosen.js'
import {
  type ConfigTarget,
  configTarget,
  readConfig,
  readTarget,
  targetName,
  writeTarget,
} from '../check/config.js'
import { detectAppStart } from '../check/detect.js'
import { detectTestPaths } from '../check/test-paths.js'
import { adapterContext } from '../install/context.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig, writeUserConfig } from '../state/store.js'
import { detectedLine, detectTemplates } from '../templates/choice.js'
import { APPLY, DETECT, filled, withRecipe } from './apply.js'
import { bindingsIn, resolveBindings } from './bindings.js'
import {
  detectRecipes,
  missingVariables,
  proposalLine,
  recipeFor,
  recipeSourceLine,
} from './recipes.js'

/**
 * `wl config apply`. It keeps every binding that is already there, so applying twice changes
 * nothing. Only the same recipe with other values takes the place of what it wrote, such as a limit.
 */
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
  const own = values.value?.length
    ? bindingsIn(config).flatMap((binding) => (binding.recipe === name ? [binding.point] : []))
    : []
  const existing = [...bindingsIn(repo), ...bindingsIn(config)]
  const others = existing.filter(({ point }) => !own.includes(point))
  const result = withRecipe(config, others, name, {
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
        ...added.map(
          ({ point, channel }) =>
            `${own.includes(point) ? 'Changed' : 'Added'} ${point} (${channel}).`,
        ),
        ...kept.map(({ point, channel }) => `Kept ${point} (${channel}).`),
        ...(recipe.note && added.length ? [recipe.note] : []),
        ...missingVariables(recipe, io.env).map(
          (one) => `Missing in this environment: ${one.name}, ${one.help}.`,
        ),
      ].join('\n'),
    )
  return EXIT.ok
}

/** `wl config detect`. It only looks at files, and writes or runs nothing. */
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
