// The sources a repository has, what each one reported and where every signal stands. A run says by
// itself what became of its work, so only what no run can tell is kept here (#551).
import { createHash } from 'node:crypto'
import { type Config, readConfig } from '../check/config.js'
import type { SignalsAction } from '../check/settings/queue.js'
import { DEFAULT_PER_DAY, SETTINGS, settingIn } from '../check/settings.js'
import type { Value } from '../contracts/schema.js'
import {
  type signalFix,
  type signalSource,
  type signalStanding,
  signalsState,
  type signalsSummary,
  type sourceReport,
} from '../contracts/signals.js'
import { matches } from '../contracts/validate.js'
import { requestState } from '../factory/claims.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { trackerIssueNumber } from '../plan/issue.js'
import { firstExposure } from '../product-errors/reach.js'
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import { webUrl } from '../shared/web-url.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import {
  readRepositoryState,
  readRun,
  readUserConfig,
  takeRepositoryTask,
  writeRepositoryState,
} from '../state/store.js'
import { parseSignals, type Reported, type Signal } from './parse.js'
import { decide, parseRule, type Rule, valuesSeen } from './rules.js'

export interface Place {
  root: string
  store: string
}
export type SourceRecord = Value<typeof signalSource>
export type SourceReport = Value<typeof sourceReport>
export type SignalStanding = Value<typeof signalStanding>
type Fix = Value<typeof signalFix>
export interface Source {
  name: string
  channel: Exclude<Binding['channel'], 'none'>
  command: string
  /** Of its command and its rules, which a grant pins. */
  fingerprint: string
  rules: Rules
}
interface Rules {
  when?: string
  ignore?: string
  perDay: number
  /** Chooses what goes before the queue, with queue-signals urgent. */
  urgent?: Rule
  chosen?: Rule
  ignored?: Rule
  /** Why a rule that somebody wrote in the file cannot be used. */
  problem?: string
}

const PREFIX = 'signals.'
const READ_TIMEOUT_MS = 60_000
const LOCK_WAIT_MS = 50
const LOCK_TRIES = 100
const DAY = 86_400_000
/** What a source is asked for, when its command reads a period as errors.read does. */
const PERIOD_MS = 7 * DAY

const layersOf = ({ root, store }: Place): (Config | null)[] => [
  readConfig(root),
  readUserConfig(store),
]

/** A setting of the signals, or its default. */
export function signalPreference(
  place: Place,
  key: 'signals-action' | 'signals-details' | 'signals-interval' | 'queue-signals',
) {
  return (
    layersOf(place)
      .map((layer) => settingIn(layer, key))
      .find((found) => found !== undefined) ?? SETTINGS[key].default
  )
}

/** What to do with a signal that deserves a task. */
export const signalsAction = (place: Place) =>
  signalPreference(place, 'signals-action') as SignalsAction

function rulesOf(name: string, layers: readonly (Config | null)[]): Rules {
  const given = (field: string) =>
    layers.map((layer) => layer?.[`${PREFIX}${name}.${field}`]).find((value) => value !== undefined)
  const rules: Rules = { perDay: DEFAULT_PER_DAY }
  const day = Number(given('per-day') ?? DEFAULT_PER_DAY)
  if (Number.isSafeInteger(day) && day > 0) rules.perDay = day
  else rules.problem = 'Its per-day is not a whole number, 1 or more.'
  for (const field of ['when', 'ignore', 'urgent'] as const) {
    const text = given(field)
    if (text === undefined || text === 'none') continue
    const read = typeof text === 'string' ? parseRule(text) : { problem: 'it is not a text' }
    if ('problem' in read) rules.problem = `Its rule ${field} cannot be used: ${read.problem}.`
    else if (field === 'urgent') rules.urgent = read.rule
    else {
      rules[field] = String(text)
      rules[field === 'when' ? 'chosen' : 'ignored'] = read.rule
    }
  }
  return rules
}

/**
 * The sources that are bound here. The fingerprint has the command and the rules, because a grant
 * is about both.
 */
export function sourcesOf(place: Place): Source[] {
  const layers = layersOf(place)
  return resolveBindings(place.root, place.store).flatMap(({ point, channel, source }) => {
    if (!point.startsWith(PREFIX) || channel === 'none') return []
    const name = point.slice(PREFIX.length)
    const rules = rulesOf(name, layers)
    const { when, ignore, urgent, perDay } = rules
    return {
      name,
      channel,
      command: source,
      rules,
      fingerprint: createHash('sha256')
        .update(JSON.stringify([source, when ?? null, ignore ?? null, urgent ?? null, perDay]))
        .digest('hex'),
    }
  })
}

/** One source by its name, or a refusal. */
export function sourceNamed(place: Place, name: string): Source {
  const source = sourcesOf(place).find((entry) => entry.name === name)
  if (!source)
    throw new CliError(
      `There is no source of signals named ${name}.`,
      EXIT.refused,
      `bind one with wl config bind ${PREFIX}${name} command "<command>", or look at them with wl signals.`,
    )
  return source
}

function stateOf({ root, store }: Place): Value<typeof signalsState> {
  const state = readRepositoryState(store, 'signals', root)
  return matches(signalsState, state) ? (state as Value<typeof signalsState>) : { sources: {} }
}

const EMPTY: Omit<SourceRecord, 'readAt' | 'command'> = {
  items: [],
  tasks: [],
  fixes: [],
  dismissed: [],
}

/** The last reading of a source, or undefined when it was never read. */
export const recordOf = (place: Place, name: string): SourceRecord | undefined =>
  stateOf(place).sources[name]
/** Every task that wl made or put in the queue, with the signal that it is of. */
export const recordedTasks = (place: Place) =>
  Object.entries(stateOf(place).sources).flatMap(([source, { tasks }]) =>
    tasks.map((task) => ({ source, ...task })),
  )

/** Take a task of the repository, after whoever has it now for a moment. */
export async function takeInTurn({ root, store }: Place, task: string) {
  let release = takeRepositoryTask(store, root, task)
  for (let tries = 0; !release && tries < LOCK_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS))
    release = takeRepositoryTask(store, root, task)
  }
  return release
}

/** One writer at a time, so a reading never loses what another command recorded meanwhile. */
export async function changeRecord(
  place: Place,
  name: string,
  change: (record: SourceRecord) => SourceRecord | undefined,
): Promise<void> {
  const { root, store } = place
  const release = await takeInTurn(place, 'signals')
  if (!release)
    throw new CliError('Another wl command is changing the signals.', EXIT.refused, 'try again.')
  try {
    const { sources } = stateOf(place)
    const next = change(sources[name] ?? { ...EMPTY, readAt: '', command: '' })
    if (next)
      writeRepositoryState(store, 'signals', root, { sources: { ...sources, [name]: next } })
  } finally {
    release()
  }
}

/** The task that a signal has by itself: the one it names, or its own page in this repository. */
export function ownTask(
  root: string,
  env: NodeJS.ProcessEnv,
  { task, url }: Pick<Signal, 'task' | 'url'>,
): { id: string; url?: string } | null {
  const link = task && webUrl(task)?.href
  const number = (address: string) =>
    trackerIssueNumber(root, env, { id: '', title: '', body: '', url: address })
  if (task && !link) return { id: task }
  if (link) return { id: String(number(link) ?? link), url: link }
  const issue = url ? number(url) : null
  return issue && url ? { id: String(issue), url } : null
}

/** The runs that correct a signal, whoever started them. */
function runsOf(
  { root, env, runs }: Reading,
  name: string,
  id: string,
  tasks: readonly (string | undefined)[],
): RunState[] {
  const urls = tasks.flatMap((url) => url ?? [])
  const issues = urls.flatMap(
    (url) => trackerIssueNumber(root, env, { id: '', title: '', body: '', url }) ?? [],
  )
  return runs.filter(
    ({ signal, tracker, issue }) =>
      (signal?.source === name && signal.item === id) ||
      (tracker?.url && urls.includes(tracker.url)) ||
      (issue !== null && issues.includes(issue)),
  )
}

interface Reading extends Place {
  env: NodeJS.ProcessEnv
  runs: RunState[]
}

/** What is needed to tell how a signal stands, read once for all of them. */
export const readingOf = (place: Place, env: NodeJS.ProcessEnv): Reading => ({
  ...place,
  env,
  runs: listRuns(place.store, { repo: place.root }),
})

/** What a signal says, without its numbers and dates, which change although nothing new is known. */
export const evidenceOf = ({ title, location, url, labels, details }: Reported) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        [title, location, url, labels, details].map((text) =>
          String(text ?? '').replace(/\d+/g, '#'),
        ),
      ),
    )
    .digest('hex')

const taskUrls = (reading: Reading, record: SourceRecord, item: Reported) => [
  ownTask(reading.root, reading.env, item)?.url,
  ...record.tasks.filter(({ id }) => id === item.id).map(({ url }) => url),
]

/** Since when the change of a run is with the people who saw the failure. */
function releasedAt(store: string, run: RunState): string | null {
  if (run.rollout) return firstExposure(readRun(store, run.id))
  return run.merge?.at ?? null
}

/**
 * What became of the corrected signals. A failure stopped when a whole day passed without it after its
 * release, because somebody can still have the old version for some hours.
 */
function followFixes(
  reading: Reading,
  name: string,
  record: SourceRecord,
  items: readonly Reported[],
  merged: ReadonlySet<string>,
  now: number,
): Fix[] {
  const at = new Date(now).toISOString()
  const known = new Set(record.fixes.map(({ run }) => run))
  const ids = new Set([
    ...items.map(({ id }) => id),
    ...record.items.map(({ id }) => id),
    ...record.tasks.map(({ id }) => id),
    ...reading.runs.flatMap(({ signal }) => (signal?.source === name ? [signal.item] : [])),
  ])
  const found = [...ids].flatMap((id) => {
    const item = [...items, ...record.items].find((entry) => entry.id === id)
    const urls = item
      ? taskUrls(reading, record, item)
      : record.tasks.filter((task) => task.id === id).map(({ url }) => url)
    return runsOf(reading, name, id, urls).flatMap((run): Fix[] => {
      if (known.has(run.id)) return []
      const released = releasedAt(reading.store, run) ?? (merged.has(run.id) ? at : null)
      return released
        ? [
            {
              id,
              run: run.id,
              slug: run.slug,
              at: released,
              ...(run.pr ? { url: run.pr.url } : {}),
            },
          ]
        : []
    })
  })
  return [...record.fixes, ...found].map((fix) => {
    if (fix.returned) return fix
    const item = items.find(({ id }) => id === fix.id)
    // Without a date, being in the list is all that says that it happens.
    const seen = item ? (item.lastSeen ?? at) : undefined
    if (fix.stopped) return seen && seen > fix.stopped ? { ...fix, returned: at } : fix
    const last = [fix.seen ?? '', seen && seen > fix.at ? seen : ''].sort().at(-1)
    const quiet = now - Math.max(Date.parse(fix.at), Date.parse(last || fix.at))
    return {
      ...fix,
      ...(last ? { seen: last } : {}),
      ...(quiet >= DAY ? { stopped: at } : {}),
    }
  })
}

/** Run one source and keep what it reported. When it fails, everything stays as it was. */
export async function readSource(
  place: Place,
  { name, command, fingerprint }: Source,
  env: NodeJS.ProcessEnv,
  now: number,
  timeoutMs = READ_TIMEOUT_MS,
): Promise<string | undefined> {
  const readAt = new Date(now).toISOString()
  const result = await runCommand(command, {
    cwd: place.root,
    env: {
      ...env,
      WHOLELOOP_ERRORS_FROM: new Date(now - PERIOD_MS).toISOString(),
      WHOLELOOP_ERRORS_TO: readAt,
      WHOLELOOP_RELEASE_COMMIT: '',
    },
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
        : parseSignals(result.stdout ?? '', env)
  if (typeof items === 'string') {
    await changeRecord(place, name, (record) => ({
      ...record,
      readAt,
      command: fingerprint,
      problem: items,
    }))
    return items
  }
  const reading = readingOf(place, env)
  // The host knows of a merge before anybody records it here.
  const said = new Map()
  const merged = new Set(
    reading.runs
      .filter(
        (run) =>
          run.pr &&
          !run.merge &&
          !['dropped', 'closed'].includes(run.phase) &&
          (run.signal?.source === name ||
            recordOf(place, name)?.tasks.some(({ url }) => url && url === run.tracker?.url)) &&
          requestState(run, { ...place, env, said, only: true }) === 'merged',
      )
      .map(({ id }) => id),
  )
  await changeRecord(place, name, ({ problem: _, ...record }) => ({
    ...record,
    readAt,
    command: fingerprint,
    fixes: followFixes(reading, name, record, items, merged, now),
    items: items.map((item) => ({
      ...item,
      foundAt: record.items.find(({ id }) => id === item.id)?.foundAt ?? readAt,
    })),
  }))
  return undefined
}

/** The moment from which a signal is a new failure, because its fix had stopped it before. */
const lastReturn = (record: SourceRecord, id: string) =>
  record.fixes
    .filter((fix) => fix.id === id && fix.returned)
    .sort((a, b) => (a.returned ?? '').localeCompare(b.returned ?? ''))
    .at(-1)

/** What wl already did with a signal, without what belongs to an earlier time that it happened. */
export function currentTask(record: SourceRecord, id: string) {
  const since = lastReturn(record, id)?.returned ?? ''
  return record.tasks.find((task) => task.id === id && task.created >= since)
}

function currentRun(reading: Reading, name: string, record: SourceRecord, item: Signal) {
  const returned = new Set(record.fixes.filter(({ returned }) => returned).map(({ run }) => run))
  const evidence = evidenceOf(item)
  const runs = runsOf(reading, name, item.id, taskUrls(reading, record, item)).filter(
    // What nobody could reproduce is worth another try once the signal says something else.
    ({ id, unreproduced, signal }) =>
      !returned.has(id) && !(unreproduced && signal?.evidence && signal.evidence !== evidence),
  )
  const over = ({ phase }: RunState) => phase === 'dropped' || phase === 'closed'
  return { run: runs.find((run) => !over(run)), over: runs.find(over) }
}

interface Judged {
  deserves: boolean
  ignored: boolean
  why: string
}

/**
 * Whether a signal deserves a task by the rules of its source, and why. Without a rule none does.
 */
export function judge({ when, chosen, ignored, ignore }: Rules, item: Signal): Judged {
  if (ignored && decide(ignored, item))
    return {
      deserves: false,
      ignored: true,
      why: `ignore is ${ignore}, and ${valuesSeen(ignored, item)}.`,
    }
  if (!chosen) return { deserves: false, ignored: false, why: 'no rule says when it deserves one.' }
  const answer = decide(chosen, item)
  return {
    deserves: answer === true,
    ignored: false,
    why: `when is ${when}, and ${valuesSeen(chosen, item)}.`,
  }
}

const reasonOf = (run: RunState) =>
  run.phase === 'dropped'
    ? `its work was dropped${run.dropReason ? `: ${run.dropReason}` : ''}`
    : 'its pull request was closed without a merge'

/** Where a signal stands: its task, the work on it and the change that had corrected it. */
function standingOf(
  reading: Reading,
  name: string,
  record: SourceRecord,
  item: Signal,
): { shown: SignalStanding; dismissed?: { reason: string; until?: string } } {
  const { details: _, task: _own, ...rest } = item
  const { run, over } = currentRun(reading, name, record, item)
  const task = currentTask(record, item.id)
  const own = ownTask(reading.root, reading.env, item)
  const known = task?.url ?? own?.url ?? own?.id
  const back = lastReturn(record, item.id)
  const closed = record.dismissed.find(({ id }) => id === item.id)
  const shown: SignalStanding = {
    ...rest,
    ...(known ? { task: known } : {}),
    ...(task?.state === 'sending' ? { uncertain: true as const } : {}),
    ...(run ? { slug: run.slug } : {}),
    ...(run?.pr ? { pullRequest: run.pr.url } : {}),
    ...(run?.unreproduced ? { unreproduced: run.unreproduced } : {}),
    ...(over && !run ? { ended: { slug: over.slug, reason: reasonOf(over) } } : {}),
    ...(back
      ? { returned: { slug: back.slug, at: back.at, ...(back.url ? { url: back.url } : {}) } }
      : {}),
  }
  if (closed)
    return {
      shown,
      dismissed: { reason: closed.reason, ...(closed.until ? { until: closed.until } : {}) },
    }
  // A task stays on the board of the team, whatever became of the work on it.
  if (over && !run && !known) return { shown, dismissed: { reason: reasonOf(over) } }
  return { shown }
}

const weight = (a: Signal, b: Signal) =>
  (b.people ?? 0) - (a.people ?? 0) || (b.count ?? 0) - (a.count ?? 0)

/** The signals of the last reading, judged by the rules of now. */
export function sourceStanding(reading: Reading, source: Source, now: number): SourceReport {
  const { name, channel, rules } = source
  const { when, ignore } = rules
  const record = recordOf(reading, name)
  const report: SourceReport = {
    source: name,
    channel,
    readAt: record?.readAt || null,
    ...((rules.problem ?? record?.problem) ? { problem: rules.problem ?? record?.problem } : {}),
    ...(when ? { when } : {}),
    ...(ignore ? { ignore } : {}),
    deserve: [],
    others: [],
    ignored: 0,
    dismissed: [],
  }
  if (!record) return report
  // What stopped is news for a week. What goes on stays until somebody looks at it.
  const fixes = record.fixes.filter(
    ({ stopped }) => !stopped || now - Date.parse(stopped) < 7 * DAY,
  )
  if (fixes.length)
    report.fixes = fixes.map(({ id, slug, at, url, seen, stopped, returned }) => ({
      ...{ id, slug, at },
      state: returned ? 'came back' : stopped ? 'stopped' : seen ? 'goes on' : 'watching',
      ...(url ? { url } : {}),
    }))
  const live = {
    ...record,
    dismissed: record.dismissed.filter(({ until }) => !until || Date.parse(until) > now),
  }
  for (const item of [...record.items].sort(weight)) {
    const { shown, dismissed } = standingOf(reading, name, live, item)
    const { deserves, ignored } = judge(rules, item)
    if (dismissed) report.dismissed.push({ id: item.id, title: item.title, ...dismissed })
    else if (ignored) report.ignored += 1
    else if (deserves && !rules.problem) report.deserve.push(shown)
    else report.others.push(shown)
  }
  return report
}

/** Whether nothing has been done yet with one that deserves a task. */
export const isOpen = ({ slug, task, uncertain }: SignalStanding) => !slug && !task && !uncertain

/** What wl status says without reading a source. Undefined when the repository has none. */
export function signalsStanding(
  place: Place,
  env: NodeJS.ProcessEnv,
  now: number,
): Value<typeof signalsSummary> | undefined {
  let sources: Source[]
  try {
    sources = sourcesOf(place).filter(({ channel }) => channel === 'command')
  } catch {
    // Broken settings are reported by the commands that need them.
    return undefined
  }
  if (!sources.length) return undefined
  const reading = readingOf(place, env)
  const reports = sources.map((source) => sourceStanding(reading, source, now))
  const read = reports.map(({ readAt }) => readAt)
  return {
    open: reports.reduce((sum, { deserve }) => sum + deserve.filter(isOpen).length, 0),
    readAt: read.includes(null) ? null : (read.sort()[0] ?? null),
  }
}

/** A signal of the last reading, or why nothing can be done with it. */
export function openSignal(
  reading: Reading,
  source: Source,
  id: string,
  now: number,
): { item: Signal; shown: SignalStanding; record: SourceRecord } {
  const refuse = (message: string, next: string): never => {
    throw new CliError(message, EXIT.refused, next)
  }
  const { name } = source
  const record = recordOf(reading, name)
  const item = record?.items.find((entry) => entry.id === id)
  if (!record || !item)
    return refuse(
      `The last reading of ${name} has no signal ${id}.`,
      `read it again with wl signals ${name}.`,
    )
  const live = record.dismissed.filter(({ until }) => !until || Date.parse(until) > now)
  const { shown, dismissed } = standingOf(reading, name, { ...record, dismissed: live }, item)
  if (dismissed)
    return refuse(
      `${id} was left out: ${dismissed.reason}.`,
      'plan it by hand with wl plan start when it is needed after all.',
    )
  return { item, shown, record }
}
