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
import { type Binding, bindingsIn } from './bindings.js'
import { dependencyFound, dependencyNames, MANIFESTS, type Manifest } from './manifests.js'

declare const __WL_RECIPES__: Record<string, unknown>
export type Proposal = Value<typeof recipeProposal>
export type RecipeSource = Value<typeof recipeSource>
const RECIPE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const INDICATOR = /^[a-z0-9_@][a-z0-9_@./+-]*$/i

type Recipe = {
  note?: string
  bindings: Binding[]
  mcp: string[]
  cli: string[]
  files: string[]
  dependencies: [Manifest, string[]][]
}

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
  const bindings = bindingsIn(raw)
  const { detect } = raw
  const dependencies = detect.dependencies ?? {}
  const cli = indicators(detect.cli)
  if (cli.some((name) => name.includes('/') || name.includes(delimiter)))
    throw new Error('Detect CLI names on PATH without giving a path.')
  const files = indicators(detect.files)
  if (files.some((name) => name.includes('/') || name.startsWith('..')))
    throw new Error('Detect files by their name at the root of the repository.')
  return {
    ...(raw.note ? { note: oneLine(raw.note, 200) } : {}),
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

export function recipeFor(root: string | null, store: string, name: string): Recipe | null {
  if (!RECIPE.test(name)) return null
  const { loaded, sources } = recipeCatalog(root, store)
  if (!loaded.has(name) && sources.some((entry) => entry.name === name && !entry.valid))
    throw new Error(`Check the bindings and detection fields in recipe ${name}.`)
  return loaded.get(name) ?? null
}

export const recipeSourceLine = ({ name, source, file, loaded, valid, detail }: RecipeSource) =>
  `Recipe ${name}: ${source}${file ? ` (${file})` : ''} · ${loaded ? 'loaded' : valid ? 'shadowed' : detail}`

export function detectRecipes(
  context: AdapterContext,
  configured: Binding[],
  adapters: readonly ClientAdapter[] = Object.values(ADAPTERS),
) {
  const root = context.root
  const catalog = recipeCatalog(root, storeRoot(context.env))
  if (!root)
    return { mcp: [], cli: [], dependencies: [], proposals: [], recipeCatalog: catalog.sources }
  const mcp = adapters.flatMap((adapter) =>
    (adapter.mcpServers?.(context) ?? []).map((server) => ({ client: adapter.id, server })),
  )
  const dependencies = MANIFESTS.map((file) => ({ file, names: dependencyNames(root, file) }))
  const bound = new Set(configured.map(({ point }) => point))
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
    const unbound = recipe.bindings.map(({ point }) => point).filter((point) => !bound.has(point))
    if (evidence.length && unbound.length)
      proposals.push({
        recipe: name,
        evidence,
        unbound,
        command: `wl config apply ${name}`,
        ...(recipe.note ? { note: recipe.note } : {}),
      })
  }
  return {
    mcp,
    cli: [...foundCommands].sort(),
    dependencies: [...foundDeps.values()],
    proposals,
    recipeCatalog: catalog.sources,
  }
}

export const proposalLine = ({ command, evidence, unbound, note }: Proposal) =>
  `${command}  (${unbound.join(', ')} · ${evidence.join(', ')})${note ? `\n  ${note}` : ''}`
