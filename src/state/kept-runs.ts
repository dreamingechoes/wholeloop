// The state of each run, kept beside its events so that work of long ago is read once (#720). The events
// are always the truth: what is kept counts only while it says which events it comes from, and it is
// worked out again when it is missing, old, cut or changed by hand.
import { hash } from 'node:crypto'
import { type BigIntStats, statSync } from 'node:fs'
import type { RunEvent } from './events.js'
import { projectRun } from './project.js'
import type { RunState } from './run-state.js'
import { eventsFile, type InvalidEvent, readRun, readRunFile, writeRunFile } from './store.js'

/** Changes with the code that turns events into a state, so that no other version is believed. */
declare const __WL_STATES__: string

/** What the events of a run say, for whoever lists them. The path is the one that they recorded. */
export interface KeptRun {
  /** The first event, which says what the log is of and when it began. */
  first: Pick<RunEvent, 'type' | 'at'> | null
  /** Null for a goal, and for a log that does not begin as a run does. */
  state: RunState | null
  /** The lines that could not be read. */
  invalid: Omit<InvalidEvent, 'run'>[]
}

const FILE = 'state.json'
/**
 * One that is at work changes with each event, and writing its state each time would cost more than it
 * saves. After an hour without any, it is worth it.
 */
const QUIET_MS = 60 * 60 * 1000

/**
 * Tells the events from any others. A write moves the ctime also when the size and the date stay the
 * same, and nobody can choose it.
 */
const identity = ({ ino, size, mtimeNs, ctimeNs }: BigIntStats) =>
  [ino, size, mtimeNs, ctimeNs].join(' ')

/** The first line says what the second has to be: of this code, from these events and complete. */
const headOf = (events: string, body: string) =>
  `${__WL_STATES__} ${events} ${hash('sha256', body)}`

function kept(store: string, run: string, events: string): KeptRun | null {
  try {
    const [head, body] = (readRunFile(store, run, FILE) ?? '').split('\n')
    return body && head === headOf(events, body) ? (JSON.parse(body) as KeptRun) : null
  } catch {
    return null
  }
}

function keep(store: string, run: string, events: string, known: KeptRun): void {
  try {
    const body = JSON.stringify(known)
    writeRunFile(store, run, FILE, `${headOf(events, body)}\n${body}\n`)
  } catch {
    // A folder that cannot be written costs time and nothing else.
  }
}

/**
 * What the events of a run say. `log` receives them when they had to be read, so that nobody reads them
 * twice. It throws when the events cannot be read, also when their state is kept.
 */
export function knownRun(
  store: string,
  run: string,
  log?: (events: RunEvent[]) => void,
  now = Date.now(),
): KeptRun {
  const stat = statSync(eventsFile(store, run), { bigint: true, throwIfNoEntry: false })
  // Asked before reading: an event that arrives in the middle makes the next look read them again.
  const events = stat && identity(stat)
  const found = events && kept(store, run, events)
  if (found) return found
  const invalid: InvalidEvent[] = []
  const all = readRun(store, run, invalid)
  log?.(all)
  const first = all[0]
  const known: KeptRun = {
    first: first ? { type: first.type, at: first.at } : null,
    state: projectRun(all),
    invalid: invalid.map(({ run: _, ...line }) => line),
  }
  if (events && now - Date.parse(all.at(-1)?.at ?? '') > QUIET_MS) keep(store, run, events, known)
  return known
}

/** The events of the runs that were listed. Those of a run whose state was kept are read when asked. */
export class RunLogs {
  readonly #read = new Map<string, RunEvent[]>()
  constructor(readonly store: string) {}

  /** Keeps what was read already. */
  set(run: string, events: RunEvent[]): void {
    this.#read.set(run, events)
  }

  /** The events of one run, in their order. */
  get(run: string): RunEvent[] {
    const events = this.#read.get(run) ?? readRun(this.store, run)
    this.#read.set(run, events)
    return events
  }
}
