// The factory shares its intake signal through the repository's per-user state.
import { rmSync } from 'node:fs'
import { factoryState, factoryWatch } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { CliError, EXIT } from '../shared/errors.js'
import { processState } from '../shared/processes.js'
import { readHold } from './service.js'
import {
  lockRepositoryTask,
  readRepositoryState,
  repositoryLock,
  takeRepositoryTask,
  writeRepositoryState,
} from './store.js'

export type FactoryState = Value<typeof factoryState>
type FactoryWatch = Value<typeof factoryWatch>

/**
 * What the factory recorded of its last pass. Null when there is none or it cannot be read. The
 * watch is there only when it belongs to that same pass.
 */
export function readFactory(store: string, root: string): FactoryState | null {
  const record = readRepositoryState(store, 'factory', root)
  if (!matches(factoryState, record)) return null
  const state = record as FactoryState
  const watch = readRepositoryState(store, 'watch', root)
  return matches(factoryWatch, watch) && (watch as FactoryWatch).started === state.started
    ? { ...state, watch: watch as FactoryWatch }
    : state
}

/**
 * Keep the state of a pass. The watch has a record of its own, so it is left out and nobody
 * overwrites it.
 */
export function saveFactory(store: string, root: string, { watch: _, ...record }: FactoryState) {
  writeRepositoryState(store, 'factory', root, record)
}

/**
 * A watch updates its progress in its own record. Sharing one file with the intake signal could
 * overwrite a stop requested from another terminal between a read and a write.
 */
export function saveWatch(store: string, root: string, record: FactoryWatch) {
  writeRepositoryState(store, 'watch', root, record)
}

/**
 * Ask a pass that is running to end when its work does. It changes nothing when none is running,
 * and does not wait.
 */
export function requestStop(store: string, root: string) {
  const previous = readFactory(store, root)
  if (previous?.phase === 'running') saveFactory(store, root, { ...previous, phase: 'stopping' })
}

const watchGone = ({ pid, process }: FactoryWatch) =>
  ['gone', 'reused'].includes(processState({ pid, process }))

/**
 * The state with one more thing: whether the process of its watch is gone, as after a power cut.
 */
export function factoryStanding(store: string, root: string) {
  const state = readFactory(store, root)
  return state?.watch && state.phase !== 'stopped' && watchGone(state.watch)
    ? { ...state, watch: { ...state.watch, stale: true as const } }
    : state
}

/** How the person frees a lock that names no owner. wl never does it for them. */
export const unownedLock = (path: string) =>
  `check that no wl run or wl factory is working here, then remove ${path}.`

/**
 * Hold the repository's queue for one controller. Only a watch may replace a stale watch, and
 * `record` writes the new holder before another candidate can look, so two cannot both replace it.
 */
export function claimFactory(
  store: string,
  root: string,
  record?: () => void,
): { release: () => void; replaced?: string } {
  if (readHold(store, root)?.now)
    throw new CliError(
      'The person stopped this factory and ended everything.',
      EXIT.refused,
      'go on with wl factory start.',
    )
  const watching = () => {
    const state = readFactory(store, root)
    return state?.phase === 'stopped' ? undefined : state?.watch
  }
  // A single pass that died leaves nothing to replace, so anyone may take its queue.
  const free = watching()
    ? lockRepositoryTask(store, root, 'factory')
    : takeRepositoryTask(store, root, 'factory')
  if (free) {
    record?.()
    return { release: free }
  }
  const holder = () => {
    const watch = watching()
    if (!watch) {
      const lock = repositoryLock(store, root, 'factory')
      throw new CliError(
        'A factory already has this repository’s queue.',
        EXIT.refused,
        lock?.state === 'unknown'
          ? unownedLock(lock.path)
          : 'ask the person to decide, or to change the policy.',
      )
    }
    if (!watchGone(watch))
      throw new CliError(
        `A factory watch already has this repository’s queue. It started at ${watch.started} (process ${watch.pid}).`,
        EXIT.refused,
        'follow it with wl status, or end it with wl factory stop.',
      )
    return watch
  }
  const stale = holder()
  if (!record)
    throw new CliError(
      `The factory watch started at ${stale.started} is stale: its process ${stale.pid} is gone.`,
      EXIT.refused,
      'replace it with wl factory --watch.',
    )
  const done = takeRepositoryTask(store, root, 'factory takeover')
  if (!done)
    throw new CliError(
      'Another watch is replacing the stale one.',
      EXIT.refused,
      'look at it with wl status.',
    )
  try {
    const { started } = holder()
    // The watch's own record shows that it is gone, even when its lock names no owner.
    const lock = repositoryLock(store, root, 'factory')
    if (lock) rmSync(lock.path, { recursive: true })
    const release = lockRepositoryTask(store, root, 'factory')
    if (!release)
      throw new CliError(
        'A factory already has this repository’s queue.',
        EXIT.refused,
        'look at it with wl status.',
      )
    record()
    return { release, replaced: started }
  } finally {
    done()
  }
}
