// The researched question that a command names, and what it spent so far. Every research command starts
// here, so all of them refuse the same way and measure the same turns.
import { homedir } from 'node:os'
import { researchBudget } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { spentSoFar } from '../cost/report.js'
import type { AdapterContext } from '../install/adapter.js'
import { resolveBindings } from '../integrations/bindings.js'
import { usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { requireRoot } from '../shared/root.js'
import type { NewEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { readerTokens } from '../state/research-angles.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { fullEvent } from '../state/store.js'
import { placesOf } from './places.js'

/** The places of a question, also of one that started before they were recorded. */
export function questionPlaces(root: string, store: string, run: RunState) {
  const all = placesOf(resolveBindings(root, store))
  return { all, chosen: run.research?.sources ?? all }
}

/** The question run named on the command line, refused when there is none here. */
export function questionRun(io: Io, slug: string | undefined, usage: string) {
  if (!slug) throw usageError('Name the question by its slug.', usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = soundRun(store, root, slug)
  if (run?.kind !== 'question')
    throw noRunNamed(slug, {
      what: 'researched question *',
      next: `wl discover start ${slug} "<question>"`,
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'question'),
    })
  return { root, store, run }
}

/** The spend as if `event` were recorded, with what every reader of the question spent on top. */
export function spentWith(
  io: Io,
  store: string,
  root: string,
  run: RunState,
  event: (spent: number | null, budget: number) => NewEvent,
) {
  const budget = run.research?.budget ?? researchBudget(readConfig(root))
  const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
  const pending = fullEvent(run.id, root, event(null, budget))
  const session = spentSoFar(store, run, context, pending)
  const read = readerTokens(run.research?.angles)
  const alone = !run.research?.angles?.some(({ turns }) => turns.length)
  return {
    budget,
    session: session.spent,
    spent: session.spent === null || read === null ? null : session.spent + read,
    reason:
      read === null && !session.reason
        ? 'the records of a reader do not say what it spent'
        : session.reason,
    // It is compared with research that one model did alone.
    ...(alone && session.cost ? { cost: session.cost } : {}),
  }
}
