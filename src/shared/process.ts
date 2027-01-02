// Runs a shell command in its own process group with a timeout, so a check that hangs or leaves
// children behind is stopped completely. Output is kept to a bounded tail.
import { endWithWl, interrupted } from './interrupt.js'
import { endGroup } from './processes.js'
import { type Ending, type Starting, startRecorded } from './running.js'

export interface CommandResult {
  exitCode: number | null
  output: string
  stdout?: string
  timedOut: boolean
  truncated: boolean
  durationMs: number
  /** It was ended because it printed nothing for `silenceMs`. It also timed out. */
  silent?: true
}

export interface CommandOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  /** Ends a command that prints nothing for this long, before its timeout. */
  silenceMs?: number | undefined
  /** Time between SIGTERM and SIGKILL when the timeout expires. */
  killGraceMs?: number
  maxBytes?: number
  captureStdout?: boolean
  /** Ends the command, and everything it started, as the timeout does. */
  signal?: AbortSignal
  /** What the records say of it. With it, the next wl ends what this one could not (#789). */
  records?: Omit<Starting, 'mark'>
}

/**
 * Run a command of the project in a shell, with all that it starts, until it ends or passes its
 * time. It does not reject when the command fails: the code, the end of its output and whether it
 * was cut are in the answer.
 */
export function runCommand(command: string, options: CommandOptions): Promise<CommandResult> {
  const { cwd, env, timeoutMs, killGraceMs = 5000, maxBytes = 2 * 1024 * 1024 } = options
  if (interrupted())
    return Promise.resolve({
      exitCode: null,
      output: '',
      timedOut: false,
      truncated: false,
      durationMs: 0,
    })
  const started = performance.now()
  return new Promise((resolve) => {
    // Before the start: a signal that arrives between the two would end wl and leave the command.
    const ended = endWithWl({
      end() {
        end()
        // Without a reader, what left the group with the output still open cannot keep wl waiting.
        setTimeout(letGo, killGraceMs).unref()
      },
      kill() {
        signalGroup('SIGKILL')
        letGo()
      },
    })
    const { child, forget } = startRecorded('sh', ['-c', command], { cwd, env }, options.records)
    const chunks: Buffer[] = []
    const stdout: Buffer[] = []
    let stdoutSize = 0
    let size = 0
    let truncated = false
    const keep = (chunk: Buffer) => {
      quiet?.refresh()
      chunks.push(chunk)
      size += chunk.length
      // Drop the oldest output past the limit: failure details are usually at the end.
      while (size > maxBytes && chunks.length > 1) {
        size -= chunks.shift()?.length ?? 0
        truncated = true
      }
    }
    child.stdout.on('data', (chunk: Buffer) => {
      keep(chunk)
      if (!options.captureStdout) return
      stdout.push(chunk)
      stdoutSize += chunk.length
      while (stdoutSize > maxBytes && stdout.length > 1) stdoutSize -= stdout.shift()?.length ?? 0
    })
    child.stderr.on('data', keep)

    let timedOut = false
    const signalGroup = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal)
      } catch {
        // The group has already exited.
      }
    }
    let killTimer: NodeJS.Timeout | undefined
    const end = () => {
      signalGroup('SIGTERM')
      killTimer ??= setTimeout(() => void (child.pid && endGroup(child.pid)), killGraceMs)
    }
    const letGo = () => {
      child.stdout.destroy()
      child.stderr.destroy()
    }
    const timer = setTimeout(() => {
      timedOut = true
      end()
    }, timeoutMs)
    let silent = false
    const quiet = options.silenceMs
      ? setTimeout(() => {
          silent = true
          timedOut = true
          end()
        }, options.silenceMs)
      : undefined
    options.signal?.addEventListener('abort', end, { once: true })
    if (options.signal?.aborted) end()

    child.on('close', async (code) => {
      clearTimeout(timer)
      clearTimeout(quiet)
      if (killTimer) clearTimeout(killTimer)
      options.signal?.removeEventListener('abort', end)
      // Children that outlived the shell still belong to the group; end them too.
      if (killTimer && child.pid) await endGroup(child.pid)
      await forget()
      ended()
      resolve({
        exitCode: timedOut ? null : code,
        output: Buffer.concat(chunks).toString('utf8'),
        ...(options.captureStdout ? { stdout: Buffer.concat(stdout).toString('utf8') } : {}),
        timedOut,
        ...(silent ? { silent } : {}),
        truncated,
        durationMs: Math.round(performance.now() - started),
      })
    })
  })
}

/** Only ends what would never end. Removing a container takes a moment. */
const END_MS = 60_000

/**
 * Asks the wrapper of an environment to remove what it started under these names. False when it could not,
 * so something may go on there.
 */
export async function endOutside(
  { source, directory, run, turn }: Ending,
  env: NodeJS.ProcessEnv,
  timeoutMs = END_MS,
): Promise<boolean> {
  const { exitCode } = await runCommand(source, {
    cwd: directory,
    env: {
      ...{ ...env, WHOLELOOP_PURPOSE: 'end', WHOLELOOP_RUN: run, WHOLELOOP_TURN: turn },
      // For a wrapper that does not know this purpose: it has nothing to do.
      WHOLELOOP_COMMAND: ':',
      WHOLELOOP_WORKTREE: directory,
      WHOLELOOP_WRAPPER_ERROR: '/dev/null',
    },
    timeoutMs,
  })
  return exitCode === 0
}
