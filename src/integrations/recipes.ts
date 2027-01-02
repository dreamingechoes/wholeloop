// Applying a recipe only records sources. Detection never connects to a service or runs a binding.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { type recipeProposal, recipeSchema, type recipeSource } from '../contracts/integrations.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { findOnPath } from '../shared/path-command.js'
import { oneLine } from '../shared/text.js'
import { storeRoot } from '../state/location.js'
import { type Binding, bindingsIn, resolveBindings } from './bindings.js'
import { dependencyFound, dependencyNames, MANIFESTS, type Manifest } from './manifests.js'

declare const __WL_RECIPES__: Record<string, unknown>
type Proposal = Value<typeof recipeProposal>
type RecipeSource = Value<typeof recipeSource>
const RECIPE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const VARIABLE = /^[A-Z][A-Z0-9_]*$/
const INDICATOR = /^\.?[a-z0-9_@][a-z0-9_@./+-]*$/i

export type Recipe = {
  note?: string
  /** The name of each value that it asks for, with what it is. */
  values: Record<string, string>
  /** What a value is when the person gives none, such as the memory of a check. */
  defaults: Record<string, string>
  /** The variables of the environment that it reads, with what each one is. */
  variables: Record<string, string>
  bindings: Binding[]
  mcp: string[]
  cli: string[]
  files: string[]
  dependencies: [Manifest, string[]][]
}

const PLACEHOLDER = /\{\{([a-z][a-z0-9-]*)\}\}/g
const placeholders = (source: string) =>
  [...source.matchAll(PLACEHOLDER)].map(([, name = '']) => name)

/** Everything in a binding that a value can complete. */
const templateOf = ({ point, source, change = '' }: Binding) => `${point}\n${source}\n${change}`

/** A value is a word of the person inside a command, so the shell gets it as one quoted argument. */
export const withValues = (source: string, values: Record<string, string>) =>
  source.replace(
    PLACEHOLDER,
    (_, name: string) => `'${(values[name] ?? '').replaceAll("'", `'\\''`)}'`,
  )

/** How a person gives the values, in the command that applies the recipe. */
export const valueArgs = ({ values, defaults }: Pick<Recipe, 'values' | 'defaults'>) =>
  Object.entries(values)
    .filter(([name]) => !(name in defaults))
    .map(([name, help]) => ` --value ${name}="<${help}>"`)
    .join('')

/** What the environment does not have yet. Only the names leave this function, never a value. */
export const missingVariables = (
  { variables }: Pick<Recipe, 'variables'>,
  env: NodeJS.ProcessEnv,
) =>
  Object.entries(variables)
    .filter(([name]) => !env[name])
    .map(([name, help]) => ({ name, help: oneLine(help, 200) }))

/** What a recipe binds. A point can ask for its last name too, such as the flag of flag.{{flag}}. */
const pointsIn = (raw: Value<typeof recipeSchema>): Binding[] =>
  Object.entries(raw.bindings).flatMap(([point, entry]) =>
    bindingsIn({ bindings: { [point.replace(PLACEHOLDER, 'name')]: entry } }).map((binding) => ({
      ...binding,
      point,
    })),
  )

function indicators(value: unknown): string[] {
  if (value === undefined) return []
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === 'string' && INDICATOR.test(item))
  )
    throw new Error('Use an array of names for detection.')
  return value
}

function parseRecipe(raw: unknown): Recipe {
  if (!matches(recipeSchema, raw)) throw new Error('The recipe does not match recipe@1.')
  const bindings = pointsIn(raw)
  const values = raw.values ?? {}
  const used = new Set(bindings.flatMap((one) => placeholders(templateOf(one))))
  if (
    Object.keys(values).some((name) => !RECIPE.test(name) || !used.has(name)) ||
    [...used].some((name) => !(name in values))
  )
    throw new Error('Declare each value that a source uses, and no other.')
  const defaults = raw.defaults ?? {}
  if (Object.entries(defaults).some(([name, value]) => !(name in values) || !value))
    throw new Error('Give a default only to a value that the recipe declares.')
  const variables = raw.variables ?? {}
  if (Object.keys(variables).some((name) => !VARIABLE.test(name)))
    throw new Error('Name each variable as the environment does, such as TRACKER_TOKEN.')
  const { detect } = raw
  const dependencies = detect.dependencies ?? {}
  const cli = indicators(detect.cli)
  if (cli.some((name) => name.includes('/') || name.includes(delimiter)))
    throw new Error('Detect CLI names on PATH without giving a path.')
  const files = indicators(detect.files)
  if (files.some((name) => name.includes('/') || name.startsWith('..')))
    throw new Error('Detect files by their name at the root of the repository.')
  return {
    ...(raw.note ? { note: oneLine(raw.note, 300) } : {}),
    values,
    defaults,
    variables,
    bindings,
    mcp: indicators(detect.mcp),
    cli,
    files,
    dependencies: MANIFESTS.map((manifest) => [manifest, indicators(dependencies[manifest])]),
  }
}

type Candidate = { name: string; source: RecipeSource['source']; file?: string; raw?: unknown }

function candidatesAt(directory: string, source: RecipeSource['source']): Candidate[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && RECIPE.test(entry.name))
      .map((entry) => ({
        name: entry.name,
        source,
        file: join(directory, entry.name, 'recipe.json'),
      }))
  } catch {
    // A project or person need not have an extension directory.
    return []
  }
}

/**
 * Every recipe that is found, and which one counts for each name: the one of the repository, then
 * the person's, then ours. One that is not valid is listed and not used.
 */
export function recipeCatalog(root: string | null, store: string) {
  const sources: RecipeSource[] = []
  const loaded = new Map<string, Recipe>()
  const candidates: Candidate[] = [
    ...Object.entries(__WL_RECIPES__).map(
      ([name, raw]): Candidate => ({ name, source: 'bundled', raw }),
    ),
    ...candidatesAt(join(store, 'recipes'), 'user'),
    // Keep the earlier documented repository location as a fallback while new
    // extensions live under .wholeloop.
    ...(root
      ? [
          ...candidatesAt(join(root, 'recipes'), 'repository'),
          ...candidatesAt(join(root, '.wholeloop', 'recipes'), 'repository'),
        ]
      : []),
  ]
  for (const { name, source, file, raw } of candidates) {
    try {
      const recipe = parseRecipe(file ? JSON.parse(readFileSync(file, 'utf8')) : raw)
      const previous = sources.find((entry) => entry.name === name && entry.loaded)
      if (previous) previous.loaded = false
      sources.push({ name, source, ...(file ? { file } : {}), valid: true, loaded: true })
      loaded.set(name, recipe)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      // Declarations can contain commands. Report the source without echoing their contents.
      sources.push({
        name,
        source,
        ...(file ? { file } : {}),
        valid: false,
        loaded: false,
        detail: 'Check the recipe schema, bindings and detection fields.',
      })
    }
  }
  return { loaded, sources: sources.sort((a, b) => a.name.localeCompare(b.name)) }
}

/** One recipe by its name, or null. It throws when the only one with that name is broken. */
export function recipeFor(root: string | null, store: string, name: string): Recipe | null {
  if (!RECIPE.test(name)) return null
  const { loaded, sources } = recipeCatalog(root, store)
  if (!loaded.has(name) && sources.some((entry) => entry.name === name && !entry.valid))
    throw new Error(`Check the bindings and detection fields in recipe ${name}.`)
  return loaded.get(name) ?? null
}

/** Whether a text is the one of a recipe, whatever the person gave as its values. */
const comesFrom = (template: string, text: string, value: string) => {
  const parts = template
    .split(/\{\{[a-z][a-z0-9-]*\}\}/)
    .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
  return new RegExp(`^${parts.join(value)}$`, 's').test(text)
}

/**
 * The bindings in use that come from a recipe. The settings only have the command, so it is compared:
 * that also knows the ones from before, and no longer calls a recipe what somebody edited.
 */
export function recipesInUse(root: string, store: string): { recipe: string; binding: Binding }[] {
  const { loaded } = recipeCatalog(root, store)
  return resolveBindings(root, store).flatMap((binding) => {
    const [recipe] =
      [...loaded].find(([, { bindings }]) =>
        bindings.some(
          ({ point, source }) =>
            comesFrom(point, binding.point, '.+') && comesFrom(source, binding.source, "'.*'"),
        ),
      ) ?? []
    return recipe ? [{ recipe, binding }] : []
  })
}

/** Where a recipe comes from and whether it counts. */
export const recipeSourceLine = ({
  name,
  source,
  file,
  loaded,
  valid,
  detail,
  missing,
}: RecipeSource) =>
  `Recipe ${name}: ${source}${file ? ` (${file})` : ''} · ${loaded ? 'loaded' : valid ? 'shadowed' : detail}${missing ? ` · needs ${missing.join(', ')}` : ''}`

const missingNames = (recipe: Recipe | undefined, env: NodeJS.ProcessEnv) => {
  const names = recipe ? missingVariables(recipe, env).map(({ name }) => name) : []
  return names.length ? { missing: names } : {}
}

/**
 * The recipes that fit what is found in the project and in the clients. A point that is already
 * bound is not proposed again.
 */
export function detectRecipes(
  context: AdapterContext,
  configured: Binding[],
  adapters: readonly ClientAdapter[] = Object.values(ADAPTERS),
) {
  const root = context.root
  const catalog = recipeCatalog(root, storeRoot(context.env))
  const sources = catalog.sources.map((source) => ({
    ...source,
    ...(source.loaded ? missingNames(catalog.loaded.get(source.name), context.env) : {}),
  }))
  if (!root) return { mcp: [], cli: [], dependencies: [], proposals: [], recipeCatalog: sources }
  const mcp = adapters.flatMap((adapter) =>
    (adapter.mcpServers?.(context) ?? []).map((server) => ({ client: adapter.id, server })),
  )
  const dependencies = MANIFESTS.map((file) => ({ file, names: dependencyNames(root, file) }))
  const bound = configured.map(({ point }) => point)
  const foundCommands = new Set<string>()
  const foundDeps = new Map<string, { file: Manifest; name: string }>()
  const proposals: Proposal[] = []
  for (const [name, recipe] of [...catalog.loaded].sort(([a], [b]) => a.localeCompare(b))) {
    const evidence = mcp
      .filter(({ server }) => recipe.mcp.includes(server))
      .map(({ client, server }) => `${client} MCP ${server}`)
    for (const command of recipe.cli.filter((cli) => findOnPath(cli, context.env))) {
      evidence.push(`${command} on PATH`)
      foundCommands.add(command)
    }
    evidence.push(
      ...recipe.files
        .filter((file) => existsSync(join(root, file)))
        .map((file) => `${file} in the repository`),
    )
    for (const [file, names] of recipe.dependencies) {
      const installed =
        dependencies.find((manifest) => manifest.file === file)?.names ?? new Set<string>()
      for (const dependency of names.filter((candidate) =>
        dependencyFound(file, installed, candidate),
      )) {
        evidence.push(`${dependency} in ${file}`)
        foundDeps.set(`${file}:${dependency}`, { file, name: dependency })
      }
    }
    // With a name to give, one that is bound says that the recipe is in use.
    const unbound = recipe.bindings
      .map(({ point }) => point)
      .filter((point) => !bound.some((other) => comesFrom(point, other, '.+')))
      .map((point) => point.replace(PLACEHOLDER, '<$1>'))
    if (evidence.length && unbound.length)
      proposals.push({
        recipe: name,
        evidence,
        unbound,
        command: `wl config apply ${name}${valueArgs(recipe)}`,
        ...(recipe.note ? { note: recipe.note } : {}),
        ...missingNames(recipe, context.env),
      })
  }
  return {
    mcp,
    cli: [...foundCommands].sort(),
    dependencies: [...foundDeps.values()],
    proposals,
    recipeCatalog: sources,
  }
}

/** One proposal, with the command that accepts it. */
export const proposalLine = ({ command, evidence, unbound, note }: Proposal) =>
  `${command}  (${unbound.join(', ')} · ${evidence.join(', ')})${note ? `\n  ${note}` : ''}`
