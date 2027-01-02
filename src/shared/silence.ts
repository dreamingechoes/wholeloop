// A client that stopped working says nothing and has no command at work (#793). This tells it from one that is
// slow: while a command of its is open, or it prints anything, no time counts.

/** The commands that a line of the client opens and closes, by the ids that it gave them. */
export interface Work {
  opens: string[]
  closes: string[]
}

export interface Silence {
  limitMs: number
  working(line: string): Work
}

/** What the client did last, for the person who reads why its turn ended. */
export interface Silent {
  seconds: number
}

/** Calls `ended` once when the client said nothing for its limit with no command open. */
export function watchSilence({ limitMs, working }: Silence, ended: (silent: Silent) => void) {
  const open = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  const wait = () => {
    clearTimeout(timer)
    if (!open.size)
      timer = setTimeout(() => ended({ seconds: Math.round(limitMs / 1000) }), limitMs)
  }
  wait()
  return {
    /** Complete lines. Anything else that the client prints also shows that it goes on. */
    heard(lines: readonly string[]) {
      for (const line of lines) {
        const { opens, closes } = working(line)
        for (const id of opens) open.add(id)
        for (const id of closes) open.delete(id)
      }
      wait()
    },
    close: () => clearTimeout(timer),
  }
}
