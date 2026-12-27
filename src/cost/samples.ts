// The steps and items that ended, read from the records for a forecast (#512). A step with an unknown
// part is left out: counted as it is, it would make the next one look cheap.
import type { RunEvent } from '../state/events.js'
import { movedPath, readMoves } from '../state/repositories.js'
import { listRunIds, readRunTypes } from '../state/store.js'
import type { Item, Sample } from './forecast.js'

const READ: ReadonlySet<RunEvent['type']> = new Set([
  'discover.finished',
  'plan.checked',
  'plan.approved',
  'check.recorded',
  'build.committed',
  'headless.turn',
  'headless.stopped',
])

type Turn = Extract<RunEvent, { type: 'headless.turn' }>['turn']

/** What some turns cost together, or null when a part of it is unknown. */
function total(turns: readonly Turn[]) {
  let tokens = 0
  let seconds = 0
  for (const turn of turns) {
    if (turn.tokens === null || turn.allowance || turn.interrupted) return null
    tokens += turn.tokens
    seconds += turn.seconds
  }
  return { tokens, seconds }
}

const ENDS = { plan: 'plan.approved', build: 'build.committed' } as const
/** What only the work of a step records, so one before its first turn is the work of a session. */
const WORK = { plan: 'plan.checked', build: 'check.recorded' } as const

/** The first plan and the first build of a run, when unattended turns did all of each. */
function unattended(events: readonly RunEvent[], step: 'plan' | 'build') {
  const turns = events.flatMap((event) =>
    event.type === 'headless.turn' && event.turn.step === step && !event.turn.review
      ? [event.turn]
      : [],
  )
  const end = turns.findIndex(({ recorded }) => recorded.includes(ENDS[step]))
  const [first] = turns
  if (end < 0 || !first?.client) return null
  const own = turns.slice(0, end + 1)
  const { client, model = null } = first
  // A build that moved up has the cost of two models, and says nothing about either.
  if (own.some((turn) => turn.client !== client || (turn.model ?? null) !== model)) return null
  if (events.some(({ type, at }) => type === WORK[step] && at < first.at)) return null
  const spent = total(own)
  return spent && { client, model, ...spent, at: own.at(-1)?.at ?? first.at }
}

/** What a run gives to later forecasts. Empty while nothing of it ended. */
export function samplesOf(events: readonly RunEvent[], repo: string): Sample[] {
  const samples: Sample[] = []
  const add = (sample: Omit<Sample, 'run' | 'repo'>) =>
    samples.push({ ...sample, run: events[0]?.run ?? '', repo })
  const researched = events.find((event) => event.type === 'discover.finished')
  if (researched?.type === 'discover.finished' && researched.cost)
    add({ step: 'discover', ...researched.cost, at: researched.at })
  const approved = events.find((event) => event.type === 'plan.approved')
  const committed = events.find((event) => event.type === 'build.committed')
  const plan = unattended(events, 'plan')
  if (plan) add({ step: 'plan', ...plan })
  else if (approved?.type === 'plan.approved' && approved.cost)
    add({ step: 'plan', ...approved.cost, at: approved.at })
  const build = unattended(events, 'build')
  const last = events
    .filter((event) => event.type === 'plan.approved' && event.at <= (committed?.at ?? ''))
    .at(-1)
  const level = (last?.type === 'plan.approved' && last.difficulty?.level) || 'normal'
  if (build) add({ step: 'build', level, ...build })
  else if (committed?.type === 'build.committed' && committed.cost)
    add({ step: 'build', level, ...committed.cost, at: committed.at })
  return samples
}

/** What an unattended run spent until it first reached the end that its policy names. */
function itemOf(events: readonly RunEvent[], repo: string): Item[] {
  const end = events.findIndex(
    (event) => event.type === 'headless.stopped' && event.stop.reason === 'endpoint',
  )
  const turns = events
    .slice(0, Math.max(0, end))
    .flatMap((event) => (event.type === 'headless.turn' ? [event.turn] : []))
  const spent = turns.some(({ client }) => client) ? total(turns) : null
  return spent ? [{ repo, at: events[end]?.at ?? '', ...spent }] : []
}

/** Everything that ended in every repository of the person. */
export function readSamples(store: string): { steps: Sample[]; items: Item[] } {
  const steps: Sample[] = []
  const items: Item[] = []
  const moves = readMoves(store)
  for (const id of listRunIds(store)) {
    const events = readRunTypes(store, id, READ)
    const [first] = events
    if (!first) continue
    const repo = movedPath(moves, first.repo, first.at)
    steps.push(...samplesOf(events, repo))
    items.push(...itemOf(events, repo))
  }
  return { steps, items }
}
