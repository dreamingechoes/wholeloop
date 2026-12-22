// Waiting is injected, so a test can move through days without real time or timers left behind.
export interface Clock {
  now(): number
  /** Resolve at the given time, or as soon as `wake` returns true. */
  sleep(until: number, wake: () => boolean): Promise<void>
}

const POLL = 1000

// Short waits against the wall clock notice a stop request from another process and stay correct
// after the machine sleeps, which one long timer does not.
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

/** Daily allowances are counted by UTC date, so a spent one returns at the next UTC midnight. */
export function nextUtcDay(now: number): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
}
