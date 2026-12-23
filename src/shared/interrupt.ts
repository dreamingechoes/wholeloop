// What wl started ends with it (#493). Each command has a process group of its own, so an interruption
// of the terminal never reaches it, and a checkout made for a trial needs somebody to remove it.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
/** A launcher such as npx passes on the signal that the terminal already sent. That is one key press. */
const SAME_PRESS_MS = 200

interface Started {
  /** Asks for an orderly end. */
  end(): void
  /** Ends it at once. */
  kill(): void
}

const started = new Set<Started>()
const clearings = new Set<() => void>()
let received: { signal: NodeJS.Signals; at: number } | undefined

/** wl is only waiting for what it started to end, so nothing new starts and nothing is recorded. */
export const interrupted = () => received !== undefined

/**
 * Ends wl by the signal itself, which is how a shell or a script tells an interruption from a check
 * that failed. It does not return, so nothing after the last command can take it for a finished one.
 */
function leave(signal: NodeJS.Signals) {
  clear()
  for (const name of SIGNALS) process.removeListener(name, onSignal)
  process.kill(process.pid, signal)
}

function clear() {
  for (const clearing of [...clearings]) clearing()
}

function onSignal(signal: NodeJS.Signals) {
  clear()
  // A trial of the setup, a headless turn and the watch of a factory have an orderly end of their own.
  if (process.listeners(signal).some((listener) => listener !== onSignal)) return
  if (!started.size) return leave(signal)
  if (!received) {
    received = { signal, at: performance.now() }
    for (const one of [...started]) one.end()
  } else if (performance.now() - received.at > SAME_PRESS_MS) {
    for (const one of [...started]) one.kill()
  }
}

function listen() {
  const needed = started.size + clearings.size > 0
  for (const signal of SIGNALS) {
    const listening = process.listeners(signal).includes(onSignal)
    // First, because a listener that runs once is already gone when the next one is called.
    if (needed && !listening) process.prependListener(signal, onSignal)
    if (!needed && listening) process.removeListener(signal, onSignal)
  }
}

/** Ends this when wl is interrupted. wl waits until the returned function says that it has ended. */
export function endWithWl(one: Started): () => void {
  started.add(one)
  listen()
  return () => {
    if (!started.delete(one)) return
    if (received && !started.size) leave(received.signal)
    listen()
  }
}

/** Lets `use` reach its end, with what it cleans up, before an interruption ends wl. */
export async function untilCleaned<T>(use: () => Promise<T>): Promise<T> {
  const cleaned = endWithWl({ end() {}, kill() {} })
  try {
    return await use()
  } finally {
    cleaned()
  }
}

/** Takes something off the terminal when wl is interrupted. The returned function forgets it. */
export function clearBeforeLeaving(clearing: () => void): () => void {
  clearings.add(clearing)
  listen()
  return () => {
    clearings.delete(clearing)
    listen()
  }
}
