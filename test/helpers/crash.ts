// Kill a real controller in the middle of a step, as a closed terminal or a full memory would.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { processStart } from '../../src/shared/processes.js'

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function eventually(done: () => unknown, limit = 12_000) {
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
  const bin = dirname(env.WL_TEST_RUN_LOG ?? '')
  const real = (env.PATH ?? '')
    .split(delimiter)
    .map((folder) => join(folder, 'wl'))
    .find((path) => existsSync(path))
  env.WL_TEST_RUN_WL = real
  writeExecutable(
    join(bin, 'wl'),
    `#!/bin/sh
if [ "$1" = pr ] && [ "$WL_TEST_RUN_HANG" = "pull request" ] && ! grep -q '"hung"' "$WL_TEST_RUN_LOG"; then
  printf '{"hung":%s}\\n' "$$" >> "$WL_TEST_RUN_LOG"
  exec sleep 60
fi
exec "$WL_TEST_RUN_WL" "$@"
`,
  )
}

/** Start a controller, wait until its client or its own command hangs in the named step and kill only the controller. */
export async function crashDuring(
  step: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  during?: () => unknown,
): Promise<number> {
  const log = env.WL_TEST_RUN_LOG ?? ''
  const hung = () => existsSync(log) && /\{"hung":(\d+)\}/.exec(readFileSync(log, 'utf8'))?.[1]
  const child = controller(args, cwd, { ...env, WL_TEST_RUN_HANG: step })
  const exited = once(child, 'exit')
  try {
    await eventually(hung)
    await during?.()
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  return Number(hung())
}
