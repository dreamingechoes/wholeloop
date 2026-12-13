// Applying a recipe only records sources. Detection never connects to a service or runs a binding.
import { readdirSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { recipeProposal } from '../contracts/integrations.js'
import type { Value } from '../contracts/schema.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { findOnPath } from '../shared/path-command.js'
import { type Binding, bindingsIn } from './bindings.js'
import { dependencyFound, dependencyNames, MANIFESTS, type Manifest } from './manifests.js'

declare const __WL_RECIPES__: Record<string, unknown>
export type Proposal = Value<typeof recipeProposal>
const RECIPE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const INDICATOR = /^[a-z0-9_@][a-z0-9_@./+-]*$/i

type Recipe = {
  bindings: Binding[]
  mcp: string[]
  cli: string[]
  dependencies: [Manifest, string[]][]
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected an object.')
  return value as Record<string, unknown>
}

function only(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new Error(`Use only ${keys.join(', ')} in this section.`)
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
  const data = object(raw)
  only(data, ['bindings', 'detect'])
  for (const entry of Object.values(object(data.bindings))) {
    const binding = object(entry)
    only(binding, ['channel', 'source', 'tool', 'change', 'value'])
    if (binding.tool !== undefined) only(object(binding.tool), ['args', 'value'])
  }
  const bindings = bindingsIn(data)
  if (!bindings.length) throw new Error('Give the recipe at least one binding.')
  const detect = object(data.detect)
  only(detect, ['mcp', 'cli', 'dependencies'])
  const dependencies = detect.dependencies === undefined ? {} : object(detect.dependencies)
  only(dependencies, MANIFESTS)
  const cli = indicators(detect.cli)
  if (cli.some((name) => name.includes('/') || name.includes(delimiter)))
    throw new Error('Detect CLI names on PATH without giving a path.')
  return {
    bindings,
    mcp: indicators(detect.mcp),
    cli,
    dependencies: MANIFESTS.map((manifest) => [manifest, indicators(dependencies[manifest])]),
  }
}

export function recipeFor(root: string | null, name: string): Recipe | null {
  if (!RECIPE.test(name)) return null
  let data = Object.hasOwn(__WL_RECIPES__, name) ? __WL_RECIPES__[name] : undefined
  try {
    if (root) {
      try {
        data = JSON.parse(readFileSync(join(root, 'recipes', name, 'recipe.json'), 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
    return data === undefined ? null : parseRecipe(data)
  } catch {
    // Config may include commands and declarations. Never echo the original parser error or file.
    throw new Error(`Check the bindings and detection fields in recipes/${name}/recipe.json.`)
  }
}

function recipeNames(root: string): string[] {
  const names = new Set(Object.keys(__WL_RECIPES__))
  try {
    for (const entry of readdirSync(join(root, 'recipes'), { withFileTypes: true }))
      if (entry.isDirectory() && RECIPE.test(entry.name)) names.add(entry.name)
  } catch {
    // A project needs no local catalog to use the bundled recipes.
  }
  return [...names].sort()
}

export function detectRecipes(
  context: AdapterContext,
  configured: Binding[],
  adapters: readonly ClientAdapter[] = Object.values(ADAPTERS),
) {
  const root = context.root
  if (!root) return { mcp: [], cli: [], dependencies: [], proposals: [] }
  const mcp = adapters.flatMap((adapter) =>
    (adapter.mcpServers?.(context) ?? []).map((server) => ({ client: adapter.id, server })),
  )
  const dependencies = MANIFESTS.map((file) => ({ file, names: dependencyNames(root, file) }))
  const bound = new Set(configured.map(({ point }) => point))
  const foundCommands = new Set<string>()
  const foundDeps = new Map<string, { file: Manifest; name: string }>()
  const proposals: Proposal[] = []
  for (const name of recipeNames(root)) {
    const recipe = recipeFor(root, name)
    if (!recipe) continue
    const evidence = mcp
      .filter(({ server }) => recipe.mcp.includes(server))
      .map(({ client, server }) => `${client} MCP ${server}`)
    for (const command of recipe.cli.filter((cli) => findOnPath(cli, context.env))) {
      evidence.push(`${command} on PATH`)
      foundCommands.add(command)
    }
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
      proposals.push({ recipe: name, evidence, unbound, command: `wl config apply ${name}` })
  }
  return { mcp, cli: [...foundCommands].sort(), dependencies: [...foundDeps.values()], proposals }
}

export const proposalLine = ({ command, evidence, unbound }: Proposal) =>
  `${command}  (${unbound.join(', ')} · ${evidence.join(', ')})`
