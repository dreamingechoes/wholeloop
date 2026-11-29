// Looks up a run by slug in the current repository; shared by build, check --for and pr.
import { existsSync, readFileSync } from 'node:fs'
import { requireRoot } from '../check/command.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { bodyHash, parseSpec } from '../plan/spec.js'
import { specPath } from '../plan/workspace.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun } from '../state/runs.js'

export interface RunContext {
  root: string
  store: string
  run: RunState
}

export function loadRun(io: Io, slug: string | undefined, usage: string): RunContext {
  if (!slug) throw new CliError(`Name the work by its slug.\nUsage: ${usage}`, EXIT.usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  if (!run)
    throw new CliError(
      `No work named ${slug} here. Start with wl plan start "<idea>".`,
      EXIT.refused,
    )
  return { root, store, run }
}

/** Refuses unless the spec is approved and unchanged since its approval. */
export function requireApprovedSpec({ root, run }: RunContext): void {
  const file = specPath(root, run.slug)
  if (!run.specHash)
    throw new CliError(
      `${run.slug} is not approved yet. Run wl plan approve ${run.slug}.`,
      EXIT.refused,
    )
  if (!existsSync(file) || bodyHash(parseSpec(readFileSync(file, 'utf8'))) !== run.specHash)
    throw new CliError(
      `The spec for ${run.slug} changed after approval. Show the person the change, then run wl plan approve ${run.slug}.`,
      EXIT.refused,
    )
}
