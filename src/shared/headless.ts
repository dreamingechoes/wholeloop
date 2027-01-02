// Run one bounded native turn and retain its output for the adapter's trace.
import { realpathSync } from 'node:fs'
import { endGroup } from './processes.js'
import { type Starting, startRecorded } from './running.js'
import { type Silence, type Silent, watchSilence } from './silence.js'

/** Set in the turns that wl starts itself, with the run they work on. */
export const HEADLESS = 'WHOLELOOP_HEADLESS'

/** The error of a turn that ended because its client stopped working. */
export const SILENT = 'client silent'

/** How long a client has to end, so that a wl inside it can end its check before everything is stopped. */
const GRACE_MS = 3000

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
  {
    records,
    silence,
  }: {
    /** What the records say of it, when its environment does not. */
    records?: Partial<Omit<Starting, 'mark'>>
    /** How long it can say nothing. Without it, only its time ends it. */
    silence?: Silence
  } = {},
): Promise<{
  output: string
  stderr: string
  code: number | null
  error?: string
  silent?: Silent
}> {
  const directory = realpathSync(cwd)
  return new Promise((resolve) => {
    let error: string | undefined
    let killing: NodeJS.Timeout | undefined
    const signal = (name: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, name)
      } catch {
        // The process may already have exited.
      }
    }
    const stop = () => {
      error = 'client interrupted'
      signal('SIGTERM')
      killing ??= setTimeout(() => void (child.pid && endGroup(child.pid)), GRACE_MS)
    }
    // Before the start: a signal that arrives between the two would end wl and leave the client.
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const { child, forget } = startRecorded(
      client,
      args,
      // Some clients use the shell directory to select the workspace for a turn.
      { cwd: directory, env: { ...env, PWD: directory, INIT_CWD: directory } },
      { command: client, run: env[HEADLESS], ...records },
      started,
    )
    let silent: Silent | undefined
    const quiet =
      silence &&
      watchSilence(silence, (found) => {
        if (error) return
        silent = found
        stop()
        error = SILENT
      })
    let output = ''
    let tail = ''
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      output += data
      const lines = (tail + data).split('\n')
      tail = lines.pop() ?? ''
      quiet?.heard(lines)
      if (stopOnLine && !error && lines.some(stopOnLine)) stop()
    })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (data: string) => {
      stderr = (stderr + data).slice(-4096)
      quiet?.heard([])
    })
    child.on('error', (failure: NodeJS.ErrnoException) => {
      error = failure.code ?? 'could not start the client'
    })
    const timer = setTimeout(() => {
      stop()
      error = 'client timed out'
    }, timeout)
    child.on('close', async (code) => {
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      clearTimeout(timer)
      quiet?.close()
      if (killing) {
        clearTimeout(killing)
        // What it started can go on after it, still in its group.
        if (child.pid) await endGroup(child.pid)
      }
      await forget()
      resolve({
        output,
        stderr,
        code,
        error: error ?? (code === 0 ? undefined : stderr.trim() || `client exited ${code}`),
        ...(silent ? { silent } : {}),
      })
    })
  })
}
