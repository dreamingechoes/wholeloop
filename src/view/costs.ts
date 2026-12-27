// What each piece of work cost. It comes from the session files of the clients, which can take more
// than a second for one item, so a cost that can no longer change is kept (#600).
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { costReport } from '../cost/report.js'
import { costRows } from '../cost/rows.js'
import { runSteps } from '../cost/steps.js'
import type { RunEvent } from '../state/events.js'
import { type KeptCost, readKeptCosts, saveKeptCosts } from '../state/kept-costs.js'
import type { RunState } from '../state/run-state.js'
import type { ViewCost } from './report.js'

/** After this long the turn that recorded the last event is over, and its session file is complete. */
const SETTLED = 3_600_000
/** The most that one look spends on costs that nobody read. The next look goes on from there. */
const PATIENCE = 5000
const NOT_READY: ViewCost = {
  state: 'not ready',
  steps: [],
  reason: 'It is read a part at a time. Look again to read more.',
}

function measured(
  run: RunState,
  runs: readonly { run: RunState; events: readonly RunEvent[] }[],
  env: NodeJS.ProcessEnv,
): ViewCost {
  const steps = new Map(runs.map(({ run, events }) => [run.id, runSteps(events)]))
  const report = costReport(run, { home: env.HOME || homedir(), env, root: run.repo }, steps)
  const rows = costRows(report.steps)
  const reason = rows.find((row) => row.reason)?.reason
  const { tokens, activeSeconds, seconds } = report.total
  return {
    state: !tokens ? 'unknown' : reason ? 'partly known' : 'known',
    ...(tokens ? { tokens: tokens.output } : {}),
    seconds: activeSeconds ?? seconds,
    steps: rows.map((row) => ({
      step: row.number === undefined ? row.step : `${row.step} ${row.number}`,
      seconds: row.activeSeconds ?? row.seconds,
      tokens: row.tokens?.output ?? null,
    })),
    ...(reason ? { reason } : !tokens ? { reason: 'Nothing of it was measured.' } : {}),
  }
}

const keyOf = (events: readonly RunEvent[]) =>
  createHash('sha256').update(JSON.stringify(events)).digest('hex')

type Item = { run: RunState; events: readonly RunEvent[] }

/** The cost of one piece of work, however long it takes to read. `items` has the rest of its project. */
export function costOf(
  store: string,
  item: Item,
  items: readonly Item[],
  env: NodeJS.ProcessEnv,
): ViewCost {
  const known = readKeptCosts(store)[item.run.id]
  if (known?.key === keyOf(item.events)) return known.cost
  try {
    return measured(item.run, items, env)
  } catch {
    return { state: 'unknown', steps: [], reason: 'It could not be read.' }
  }
}

/** The cost of each run by its id. `items` has the work that matters most first. */
export function costsOf(
  store: string,
  items: readonly Item[],
  env: NodeJS.ProcessEnv,
  now: number,
  patience = PATIENCE,
): Map<string, ViewCost> {
  const kept = readKeptCosts(store)
  const next: Record<string, KeptCost> = {}
  const costs = new Map<string, ViewCost>()
  const started = performance.now()
  let changed = false
  for (const { run, events } of items) {
    const key = keyOf(events)
    const known = kept[run.id]
    if (known?.key === key) {
      next[run.id] = known
      costs.set(run.id, known.cost)
      continue
    }
    if (performance.now() - started > patience) {
      costs.set(run.id, NOT_READY)
      continue
    }
    let cost: ViewCost
    try {
      cost = measured(
        run,
        items.filter((other) => other.run.repo === run.repo),
        env,
      )
    } catch (error) {
      cost = { state: 'unknown', steps: [], reason: `It could not be read: ${String(error)}` }
      costs.set(run.id, cost)
      continue
    }
    costs.set(run.id, cost)
    if (now - Date.parse(events.at(-1)?.at ?? '') < SETTLED) continue
    next[run.id] = { key, cost }
    changed = true
  }
  if (changed) saveKeptCosts(store, next)
  return costs
}
