// The routines a repository has, what each one found and where every proposal stands. A run says by
// itself what became of its proposal, so only what no run can tell is stored here.
import { createHash } from 'node:crypto'
import {
  maintenanceState,
  type maintenanceSummary,
  type proposal,
  type proposalStanding,
  type routineRecord,
  type routineReport,
} from '../contracts/maintenance.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { requestState } from '../factory/claims.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readRepositoryState, takeRepositoryTask, writeRepositoryState } from '../state/store.js'
import { parseItems } from './items.js'

export type Proposal = Value<typeof proposal>
export type RoutineReport = Value<typeof routineReport>
type RoutineRecord = Value<typeof routineRecord>
type Standing = Value<typeof proposalStanding>
export interface Place {
  root: string
  store: string
}
interface Routine {
  name: string
  source: string
  /** Of its command, which a grant pins. */
  fingerprint: string
}

const PREFIX = 'maintenance.'
/** A routine can ask a registry about every dependency, which takes longer than reading a queue. */
const READ_TIMEOUT_MS = 60_000
const LOCK_WAIT_MS = 50
const LOCK_TRIES = 100

const routineOf = ({ point, source }: Binding): Routine => ({
  name: point.slice(PREFIX.length),
  source,
  fingerprint: createHash('sha256').update(source).digest('hex'),
})

/** The routines that are bound to a command here. */
export const routinesOf = ({ root, store }: Place): Routine[] =>
  resolveBindings(root, store)
    .filter(({ point, channel }) => point.startsWith(PREFIX) && channel === 'command')
    .map(routineOf)

/** One routine by its name, or a refusal. */
export function routineNamed(place: Place, name: string): Routine {
  const routine = routinesOf(place).find((entry) => entry.name === name)
  if (!routine)
    throw new CliError(
      `There is no maintenance routine named ${name}.`,
      EXIT.refused,
      `bind one with wl config bind ${PREFIX}${name} command "<command>", or look at them with wl maintain.`,
    )
  return routine
}

function stateOf({ root, store }: Place): Value<typeof maintenanceState> {
  const state = readRepositoryState(store, 'maintenance', root)
  return matches(maintenanceState, state)
    ? (state as Value<typeof maintenanceState>)
    : { routines: {} }
}

/** What a routine found the last time, or undefined when it was never read. */
export const recordOf = (place: Place, name: string): RoutineRecord | undefined =>
  stateOf(place).routines[name]

/** Only one writer at a time, so a start and a dismissal cannot both take the same proposal. */
export async function withProposals<T>({ root, store }: Place, work: () => T | Promise<T>) {
  // Each holder needs a moment, and two lanes of the factory can start at the same time.
  let release = takeRepositoryTask(store, root, 'maintenance')
  for (let tries = 0; !release && tries < LOCK_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS))
    release = takeRepositoryTask(store, root, 'maintenance')
  }
  if (!release)
    throw new CliError(
      'Another wl command is changing the maintenance proposals.',
      EXIT.refused,
      'try again.',
    )
  try {
    return await work()
  } finally {
    release()
  }
}

function save(place: Place, name: string, entry: RoutineRecord) {
  const { routines } = stateOf(place)
  writeRepositoryState(place.store, 'maintenance', place.root, {
    routines: { ...routines, [name]: entry },
  })
}

/** Run one routine and keep what it found. When it fails, the earlier proposals stay. */
export async function readRoutine(
  place: Place,
  { name, source, fingerprint }: Routine,
  env: NodeJS.ProcessEnv,
  now: number,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<string | undefined> {
  const result = await runCommand(source, {
    cwd: place.root,
    env,
    timeoutMs,
    killGraceMs: 1000,
    captureStdout: true,
  })
  const items = result.timedOut
    ? `Its command did not finish in ${timeoutMs / 1000} seconds.`
    : result.exitCode !== 0
      ? `Its command failed with exit code ${result.exitCode}.`
      : result.truncated
        ? 'Its command printed too much.'
        : parseItems(result.stdout ?? '')
  const problem = typeof items === 'string' ? items : undefined
  const readAt = new Date(now).toISOString()
  await withProposals(place, () => {
    const earlier = recordOf(place, name)
    save(place, name, {
      readAt,
      command: fingerprint,
      ...(problem ? { problem } : {}),
      items:
        typeof items === 'string'
          ? (earlier?.items ?? [])
          : items.map((item) => ({
              ...item,
              foundAt: earlier?.items.find(({ id }) => id === item.id)?.foundAt ?? readAt,
            })),
      dismissed: earlier?.dismissed ?? [],
      ...(earlier?.merged ? { merged: earlier.merged } : {}),
    })
  })
  return problem
}

/** The runs that came from a routine. */
export const runsOf = ({ root, store }: Place, name: string) =>
  listRuns(store, { repo: root }).filter(({ maintenance }) => maintenance?.routine === name)

const OVER = ['released', 'learned', 'done']
/** The runs that still need work or somebody's review. */
export function unfinishedRuns(place: Place, name: string) {
  const merged = recordOf(place, name)?.merged ?? []
  return runsOf(place, name).filter(
    ({ id, merge, phase }) =>
      !merge && !merged.includes(id) && !['dropped', 'closed', ...OVER].includes(phase),
  )
}

/** Ask the host what became of the open requests, which leave their place once they are over. */
export async function settleRequests(place: Place, name: string, env: NodeJS.ProcessEnv) {
  const merged = unfinishedRuns(place, name).filter(
    (run) => requestState(run, { ...place, env, said: new Map() }) === 'merged',
  )
  if (!merged.length) return
  await withProposals(place, () => {
    const record = recordOf(place, name)
    if (record)
      save(place, name, {
        ...record,
        merged: [...(record.merged ?? []), ...merged.map(({ id }) => id)],
      })
  })
}

function standingOf(item: Pick<Proposal, 'id' | 'title' | 'url' | 'foundAt'>, run?: RunState) {
  const { id, title, url, foundAt } = item
  return {
    id,
    title,
    ...(url ? { url } : {}),
    foundAt,
    ...(run ? { slug: run.slug } : {}),
    ...(run?.pr ? { pullRequest: run.pr.url } : {}),
  }
}

const reasonOf = (run: RunState) =>
  run.phase === 'dropped'
    ? `its work was dropped${run.dropReason ? `: ${run.dropReason}` : ''}`
    : 'its pull request was closed without a merge'

/** Where each proposal of a routine stands, from its last reading and the recorded runs. */
export function routineStanding(place: Place, name: string): RoutineReport {
  const record = recordOf(place, name)
  const runs = runsOf(place, name)
  const open: Standing[] = []
  const dismissed: Standing[] = []
  for (const item of record?.items ?? []) {
    const own = runs.filter(({ maintenance }) => maintenance?.item === item.id)
    const closed = record?.dismissed.find(({ id }) => id === item.id)
    const over = own.find(({ phase }) => phase === 'dropped' || phase === 'closed')
    if (own.some(({ phase }) => phase !== 'dropped' && phase !== 'closed')) continue
    if (closed) dismissed.push({ ...standingOf(item), reason: closed.reason })
    else if (over) dismissed.push({ ...standingOf(item, over), reason: reasonOf(over) })
    else open.push(standingOf(item))
  }
  // A started one stays in the list also when the routine does not see it any more.
  const started = unfinishedRuns(place, name).map((run) => ({
    id: run.maintenance?.item ?? '',
    title: run.tracker?.title ?? run.slug,
    slug: run.slug,
    ...(run.pr ? { pullRequest: run.pr.url } : {}),
  }))
  return {
    routine: name,
    readAt: record?.readAt ?? null,
    ...(record?.problem ? { problem: record.problem } : {}),
    open,
    started,
    dismissed,
  }
}

/** An open proposal with its text. Throws with what became of it when it is not open. */
export function openProposal(place: Place, name: string, id: string): Proposal {
  const refuse = (message: string, next: string): never => {
    throw new CliError(message, EXIT.refused, next)
  }
  const own = runsOf(place, name).filter(({ maintenance }) => maintenance?.item === id)
  const taken = own.find((run) => run.phase !== 'dropped' && run.phase !== 'closed')
  if (taken)
    return refuse(
      `${id} was already started as ${taken.slug}.`,
      `look at it with wl status ${taken.slug}.`,
    )
  const { open, dismissed } = routineStanding(place, name)
  const item = recordOf(place, name)?.items.find((entry) => entry.id === id)
  if (item && open.some((entry) => entry.id === id)) return item
  const closed = dismissed.find((entry) => entry.id === id)
  if (closed)
    return refuse(
      `${id} was dismissed: ${closed.reason}.`,
      'plan it by hand with wl plan start when it is needed after all.',
    )
  return refuse(
    `The routine ${name} has no proposal ${id}.`,
    `read it again with wl maintain ${name}.`,
  )
}

/** Leave a proposal out from now on, with the reason. Finding it again does not bring it back. */
export const dismissProposal = (
  place: Place,
  name: string,
  id: string,
  reason: string,
  now: number,
) =>
  withProposals(place, () => {
    const { title } = openProposal(place, name, id)
    const record = recordOf(place, name)
    if (record)
      save(place, name, {
        ...record,
        dismissed: [...record.dismissed, { id, title, at: new Date(now).toISOString(), reason }],
      })
  })

/** What wl status says without running a routine. Undefined when the repository has none. */
export function maintenanceStanding(place: Place): Value<typeof maintenanceSummary> | undefined {
  let routines: Routine[]
  try {
    routines = routinesOf(place)
  } catch {
    // Broken settings are reported by the commands that need them.
    return undefined
  }
  if (!routines.length) return undefined
  const reports = routines.map(({ name }) => routineStanding(place, name))
  const read = reports.map(({ readAt }) => readAt)
  return {
    open: reports.reduce((sum, { open }) => sum + open.length, 0),
    readAt: read.includes(null) ? null : (read.sort()[0] ?? null),
  }
}
