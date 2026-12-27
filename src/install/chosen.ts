// Which client and which scope a command was asked for, or how to ask for one that works.
import { ADAPTERS } from '../../adapters/index.js'
import { clientModules } from '../../adapters/registry.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { AdapterContext, ClientAdapter, Scope } from './adapter.js'

/**
 * The adapter of a client by its id. Refuses an unknown one, and one whose module failed with what
 * to look at.
 */
export function adapterFor(id: string | undefined, usage: string): ClientAdapter {
  const adapter = id && Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id] : undefined
  const failure = clientModules().find((module) => module.id === id && !module.loaded)
  if (failure)
    throw new CliError(
      `The client module ${id} failed: ${failure.findings
        .filter(({ ok }) => !ok)
        .map(({ name }) => name)
        .join(', ')}.`,
      EXIT.refused,
      `run wl doctor ${id} to inspect the module.`,
    )
  if (!adapter) throw usageError(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`, usage)
  return adapter
}

/** Where to install: for the person or for this repository. */
export function scopeOf(value: string | undefined, ctx: AdapterContext): Scope {
  const scope = (value ?? 'user') as Scope
  if (scope !== 'user' && scope !== 'project')
    throw new CliError(
      '--scope is user or project.',
      EXIT.usage,
      'run it again with --scope user or --scope project.',
    )
  if (scope === 'project' && !ctx.root)
    throw new CliError(
      'Project scope needs a git repository.',
      EXIT.refused,
      'ask the person to run it inside the repository, or use --scope user.',
    )
  return scope
}
