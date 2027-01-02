// How a command says what it is doing while it runs (#488), without knowing whether anyone watches.
// It imports nothing: what draws it knows every command, and the commands use this.

export interface Step {
  end(ok: boolean): void
}

export interface Live {
  /** Shows a step and its time until it ends, and under it the note, read each time it is drawn. */
  step(name: string, note?: () => string | undefined): Step
}

const MINUTE = 60_000

/**
 * Says each minute which step goes on, for a program that reads what wl prints. Without a word for minutes, a model
 * takes a slow check for one that is stuck, and ends it.
 */
export const eachMinute = (say: (text: string) => void): Live => ({
  step(name) {
    let minutes = 0
    const timer = setInterval(() => {
      minutes += 1
      say(`Still on ${name}, after ${minutes} min. It ends by itself, so wait for it.`)
    }, MINUTE)
    timer.unref()
    return { end: () => clearInterval(timer) }
  },
})

/** Runs work as a step where someone is watching, and only runs it anywhere else. */
export async function during<T>(
  live: Live | undefined,
  name: string,
  work: () => T | Promise<T>,
  ok: (result: T) => boolean = () => true,
): Promise<T> {
  const step = live?.step(name)
  let passed = false
  try {
    const result = await work()
    passed = ok(result)
    return result
  } finally {
    step?.end(passed)
  }
}
