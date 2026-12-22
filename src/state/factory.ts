// The factory shares its intake signal through the repository's per-user state.
import { execFileSync } from 'node:child_process'
import { CliError, EXIT } from '../cli/errors.js'
import { factoryState, factoryWatch } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import {
  clearRepositoryTask,
  lockRepositoryTask,
  readRepositoryState,
  writeRepositoryState,
} from './store.js'

export type FactoryState = Value<typeof factoryState>
export type FactoryWatch = Value<typeof factoryWatch>

export function readFactory(store: string, root: string): FactoryState | null {
  const record = readRepositoryState(store, 'factory', root)
  if (!matches(factoryState, record)) return null
  const state = record as FactoryState
  const watch = readRepositoryState(store, 'watch', root)
  return matches(factoryWatch, watch) && (watch as FactoryWatch).started === state.started
    ? { ...state, watch: watch as FactoryWatch }
    : state
}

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

export function requestStop(store: string, root: string) {
  const previous = readFactory(store, root)
  if (previous?.phase === 'running') saveFactory(store, root, { ...previous, phase: 'stopping' })
}

/** When a process started, so a reused process id is not taken for the watch that recorded it. */
export function processStart(pid: number, env: NodeJS.ProcessEnv): string | undefined {
  try {
    return (
      execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
        // The same instant must read the same after the machine changes its time zone.
        env: { ...env, LC_ALL: 'C', TZ: 'UTC' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || undefined
    )
  } catch {
    return undefined
  }
}

export function watchGone(watch: FactoryWatch, env: NodeJS.ProcessEnv): boolean {
  try {
    process.kill(watch.pid, 0)
  } catch (error) {
    // A process of another user still exists. Only a missing one frees the queue.
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }
  const started = watch.process && processStart(watch.pid, env)
  return Boolean(started && started !== watch.process)
}

export function factoryStanding(store: string, root: string, env: NodeJS.ProcessEnv) {
  const state = readFactory(store, root)
  return state?.watch && state.phase !== 'stopped' && watchGone(state.watch, env)
    ? { ...state, watch: { ...state.watch, stale: true as const } }
    : state
}

/**
 * Hold the repository's queue for one controller. Only a watch may replace a stale watch, and
 * `record` writes the new holder before another candidate can look, so two cannot both replace it.
 */
export function claimFactory(
  store: string,
  root: string,
  env: NodeJS.ProcessEnv,
  record?: () => void,
): { release: () => void; replaced?: string } {
  const free = lockRepositoryTask(store, root, 'factory')
  if (free) {
    record?.()
    return { release: free }
  }
  const holder = () => {
    const state = readFactory(store, root)
    const watch = state?.phase === 'stopped' ? undefined : state?.watch
    if (!watch)
      throw new CliError(
        'A factory already has this repository’s queue.',
        EXIT.refused,
        'ask the person to decide, or to change the policy.',
      )
    if (!watchGone(watch, env))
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
  const done = lockRepositoryTask(store, root, 'factory takeover')
  if (!done)
    throw new CliError(
      'Another watch is replacing the stale one.',
      EXIT.refused,
      'look at it with wl status.',
    )
  try {
    const { started } = holder()
    clearRepositoryTask(store, root, 'factory')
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
