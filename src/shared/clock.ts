// Waiting is injected, so a test can move through days without real time or timers left behind.
export interface Clock {
  now(): number
  /** Resolve at the given time, or as soon as `wake` returns true. */
  sleep(until: number, wake: () => boolean): Promise<void>
}

/** How long to wait for something outside wl. A variable shortens it for tests. */
export function patience(env: NodeJS.ProcessEnv, name: string, ms: number): number {
  const value = env[name] ? Number(env[name]) : Number.NaN
  return Number.isFinite(value) && value >= 0 ? value : ms
}

// Reading one small file four times a second costs nothing, and a stop is noticed at once.
const POLL = 250

/**
 * The real clock. Short waits against the wall clock notice a stop request from another process and
 * stay correct after the machine sleeps, which one long timer does not.
 */
export const systemClock: Clock = {
  now: () => Date.now(),
  async sleep(until, wake) {
    while (!wake()) {
      const left = until - Date.now()
      if (left <= 0) return
      await new Promise((resolve) => setTimeout(resolve, Math.min(POLL, left)))
    }
  },
}

const MINUTE = 60_000
const LONGEST_PAUSE = 60 * MINUTE

/** How long to wait after each failure in a row: 1, 2, 4, 8 minutes and so on, up to an hour. */
export const pauseAfter = (failures: number) =>
  Math.min(LONGEST_PAUSE, 2 ** (failures - 1) * MINUTE)

/** Daily allowances are counted by UTC date, so a spent one returns at the next UTC midnight. */
export function nextUtcDay(now: number): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
}
