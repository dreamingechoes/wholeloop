// Starts the plan of a change, for a person, for a run and for the factory.
import { EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { openPlan, surroundings } from './open.js'
import { originsOf, type Source } from './origins.js'
import { changeAsked, startArgs } from './start-args.js'
import { startInitiative } from './start-initiative.js'
import { startPayload, startText } from './start-report.js'

/**
 * Start the plan of a change: its folder, its record and what it comes from. The factory passes
 * `source` for what a person would say with options.
 */
export async function startPlan(args: string[], io: Io, source: Source = {}): Promise<number> {
  const { values, positionals } = startArgs(args)
  if (values.type === 'initiative') return startInitiative(values, positionals, io)
  const { slug, idea } = changeAsked(values, positionals)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const from = originsOf({ root, store, slug, values, source }, io)
  const plan = openPlan({ root, store, slug, idea, source }, from, io)
  const around = surroundings({ root, store, slug, idea }, from, io.env)
  const started = { io, root, slug, from, source, plan, around }
  if (values.json) printJson(io, 'wholeloop/plan-start@1', startPayload(started))
  else io.out(startText(started))
  return EXIT.ok
}
