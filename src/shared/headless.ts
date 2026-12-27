// Run one bounded native turn and retain its output for the adapter's trace.
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'

/** Set in the turns that wl starts itself, with the run they work on. */
export const HEADLESS = 'WHOLELOOP_HEADLESS'

/**
 * Run a client until it ends, passes its time or prints the line that stops it. It always answers:
 * a client that failed comes back with its code and its output, and one that was stopped with an
 * `error`. Its whole group of processes ends with it.
 */
export function runTurn(
  client: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeout = 15 * 60 * 1000,
  stopOnLine?: (line: string) => boolean,
  /** Called with the process that leads the client's group, before anything is read from it. */
  started?: (pid: number) => void,
): Promise<{ output: string; stderr: string; code: number | null; error?: string }> {
  const directory = realpathSync(cwd)
  return new Promise((resolve) => {
    let error: string | undefined
    const stop = () => {
      error = 'client interrupted'
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // The process may already have exited.
      }
    }
    // Before the start: a signal that arrives between the two would end wl and leave the client.
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const child = spawn(client, args, {
      cwd: directory,
      // Some clients use the shell directory to select the workspace for a turn.
      env: { ...env, PWD: directory, INIT_CWD: directory },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (child.pid) started?.(child.pid)
    let output = ''
    let tail = ''
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      output += data
      if (stopOnLine && !error) {
        const lines = (tail + data).split('\n')
        tail = lines.pop() ?? ''
        if (lines.some(stopOnLine)) stop()
      }
    })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (data: string) => {
      stderr = (stderr + data).slice(-4096)
    })
    child.on('error', (failure: NodeJS.ErrnoException) => {
      error = failure.code ?? 'could not start the client'
    })
    const timer = setTimeout(() => {
      stop()
      error = 'client timed out'
    }, timeout)
    child.on('close', (code) => {
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      clearTimeout(timer)
      resolve({
        output,
        stderr,
        code,
        error: error ?? (code === 0 ? undefined : stderr.trim() || `client exited ${code}`),
      })
    })
  })
}
