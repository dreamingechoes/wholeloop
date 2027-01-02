// Starts the repository's app for criteria checked by app command, and stops it with every process
// it started (#411). Criteria share one instance per attempt, so their state carries in spec order.
import { createServer } from 'node:net'
import type { AppSettings } from '../check/chosen.js'
import { endWithWl, interrupted } from '../shared/interrupt.js'
import { endGroup } from '../shared/processes.js'
import { startRecorded } from '../shared/running.js'

interface RunningApp {
  url: string
  stop(): Promise<void>
}

export type AppStart = { app: RunningApp } | { reason: string; output: string }

const KEEP_BYTES = 64 * 1024
const PROBE_MS = 2000
const STOP_GRACE_MS = 3000

/** A port free on the loopback interface now. Another process could take it before the app. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => (port ? resolve(port) : reject(new Error('No free port was found.'))))
    })
  })
}

/** A status below 400 means the app answers; a redirect to a login page still counts. */
async function answers(target: string, timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    })
    await response.body?.cancel()
    return response.status < 400
  } catch {
    return false
  }
}

const target = (url: string, entry: string) => (entry.startsWith('/') ? `${url}${entry}` : entry)

/**
 * Starts `app-start` in its own process group with PORT, HOST and WHOLELOOP_APP_URL, and waits
 * until every `app-ready` entry answers. On any failure the group is already stopped.
 */
export async function startApp(
  settings: AppSettings,
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<AppStart> {
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  if (interrupted()) return { reason: 'wl was interrupted', output: '' }
  // Before the start: a signal that arrives between the two would end wl and leave the app.
  const ended = endWithWl({ end: () => void stop(), kill: () => signalGroup('SIGKILL') })
  const { child, forget } = startRecorded(
    'sh',
    ['-c', settings.start],
    {
      cwd: options.cwd,
      env: { ...options.env, PORT: String(port), HOST: '127.0.0.1', WHOLELOOP_APP_URL: url },
    },
    { command: 'app-start' },
  )
  const chunks: Buffer[] = []
  let size = 0
  const keep = (chunk: Buffer) => {
    chunks.push(chunk)
    size += chunk.length
    while (size > KEEP_BYTES && chunks.length > 1) size -= chunks.shift()?.length ?? 0
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  const state: { exit: { code: number | null; signal: NodeJS.Signals | null } | null } = {
    exit: null,
  }
  const exited = new Promise<void>((resolve) => {
    child.on('exit', (code, signal) => {
      state.exit = { code, signal }
      resolve()
    })
    child.on('error', () => resolve())
  })
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      if (child.pid) process.kill(-child.pid, signal)
    } catch {
      // The group has already exited.
    }
  }
  let stopped: Promise<void> | null = null
  // The shell may exit while servers it started keep the group alive, so the group always gets
  // SIGKILL after the grace period, never only the shell.
  const stop = () =>
    (stopped ??= (async () => {
      signalGroup('SIGTERM')
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, STOP_GRACE_MS))])
      if (child.pid) await endGroup(child.pid)
      await exited
      child.stdout.destroy()
      child.stderr.destroy()
      await forget()
      ended()
    })())
  const output = () => Buffer.concat(chunks).toString('utf8')
  const failed = async (reason: string): Promise<AppStart> => {
    await stop()
    return { reason, output: output() }
  }

  const deadline = Date.now() + settings.timeoutMs
  let pending = [...settings.ready]
  while (pending.length) {
    // A start command may leave its servers running and exit 0; only a failure ends the wait.
    if (state.exit && state.exit.code !== 0) {
      const { code, signal } = state.exit
      return failed(
        `app-start exited ${code === null ? `on ${signal}` : `with code ${code}`} before the app was ready`,
      )
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0)
      return failed(
        `the app did not answer ${pending.join(' and ')} within ${Math.round(settings.timeoutMs / 1000)}s`,
      )
    const results = await Promise.all(
      pending.map((entry) => answers(target(url, entry), Math.min(PROBE_MS, remaining))),
    )
    pending = pending.filter((_, index) => !results[index])
    if (pending.length) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return { app: { url, stop } }
}
