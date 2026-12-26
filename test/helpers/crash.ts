// Kill a real controller in the middle of a step, as a closed terminal or a full memory would.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { processStart } from '../../src/shared/processes.js'
import type { RunEvent } from '../../src/state/events.js'
import { readReviews } from '../../src/state/reviews.js'
import { listRuns } from '../../src/state/runs.js'

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The limit only ends what never comes, so a busy computer does not fail the case (#678). */
export async function eventually(done: () => unknown, limit = 120_000) {
  const until = Date.now() + limit
  while (!done()) {
    if (Date.now() > until) throw new Error('The expected state was not reached in time.')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** When no running process started, in the form this system records. */
export const EARLIER =
  process.platform === 'linux'
    ? (processStart(process.pid) ?? '').replace(/\d+$/, '1')
    : 'Mon Jan  6 10:00:00 2020'

/** The id of a process that has certainly ended. */
export async function endedProcess(): Promise<number> {
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
  await once(child, 'exit')
  return child.pid ?? 0
}

export function controller(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return spawn(process.execPath, [join(process.cwd(), 'dist', 'wl.mjs'), ...args], {
    cwd,
    env,
    stdio: 'ignore',
  })
}

/** wl itself runs the pull request step, so its command is what waits there and not the client. */
export function hangPublishing(env: NodeJS.ProcessEnv) {
  const bin = dirname(env.WHOLELOOP_TEST_RUN_LOG ?? '')
  const real = (env.PATH ?? '')
    .split(delimiter)
    .map((folder) => join(folder, 'wl'))
    .find((path) => existsSync(path))
  env.WHOLELOOP_TEST_RUN_WL = real
  writeExecutable(
    join(bin, 'wl'),
    `#!/bin/sh
if [ "$1" = pr ] && [ "$WHOLELOOP_TEST_RUN_HANG" = "pull request" ] && ! grep -q '"hung"' "$WHOLELOOP_TEST_RUN_LOG"; then
  printf '{"hung":%s}\\n' "$$" >> "$WHOLELOOP_TEST_RUN_LOG"
  exec sleep 60
fi
exec "$WHOLELOOP_TEST_RUN_WL" "$@"
`,
  )
}

/**
 * Whether the controller has recorded the conversation of every turn in progress. The client names it
 * before it hangs, but on a busy machine the controller can read that line much later, and a kill in
 * between leaves a turn that nothing can measure.
 */
const heard = (store: string) => {
  const events = new Map<string, RunEvent[]>()
  listRuns(store, { events })
  return [...events.values()].every((all) => {
    const open = all.slice(all.map(({ type }) => type).lastIndexOf('headless.turn-started'))
    const [first] = open
    return (
      first?.type !== 'headless.turn-started' ||
      first.reserved.tokens === 0 ||
      open.some(({ type }) => type === 'headless.conversation' || type === 'headless.turn')
    )
  })
}

/**
 * Whether a review by angles has recorded the client that hangs. The client starts to work before its
 * process is saved, and a kill in between leaves one that no later command knows how to stop.
 */
const readerKnown = (store: string, root: string, pid: number) => {
  const angles = readReviews(store, root).at(-1)?.angles
  return !angles || angles.some(({ working }) => working?.pid === pid)
}

/** Start a controller, wait until its client or its own command hangs in the named step and kill only the controller. */
export async function crashDuring(
  step: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  during?: () => unknown,
  signal: NodeJS.Signals = 'SIGKILL',
): Promise<number> {
  const log = env.WHOLELOOP_TEST_RUN_LOG ?? ''
  const hung = () => existsSync(log) && /\{"hung":(\d+)\}/.exec(readFileSync(log, 'utf8'))?.[1]
  const child = controller(args, cwd, { ...env, WHOLELOOP_TEST_RUN_HANG: step })
  const exited = once(child, 'exit')
  try {
    await eventually(hung)
    await eventually(() => heard(env.WHOLELOOP_HOME ?? ''))
    // No step of the run hangs here, so it is one of its reviews.
    if (step === 'none')
      await eventually(() => readerKnown(env.WHOLELOOP_HOME ?? '', cwd, Number(hung())))
    await during?.()
  } finally {
    child.kill(signal)
    await exited
  }
  return Number(hung())
}
