// Decides who gets the look of a terminal (#488): only a person who runs wl there themselves. A
// client, a headless turn, a pipe, a file and --json get the plain text, byte by byte.
import { isOwnTerminal } from '../person/place.js'
import type { Io } from '../shared/io.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import { LiveLines } from './live.js'
import { look } from './look.js'

/** What a terminal that does not say its width is taken for. */
const COLUMNS = 80
/** Narrower than this, breaking lines makes them harder to read. */
const NARROW = 40

function wantsPlain(env: NodeJS.ProcessEnv): boolean {
  // https://no-color.org: any value that is not empty.
  if (env.NO_COLOR || env.TERM === 'dumb') return true
  try {
    return readUserConfig(storeRoot(env))?.terminal === 'plain'
  } catch {
    // A file that cannot be read has its own error where it is used.
    return true
  }
}

/** Whether the text can have colour and lines that change. */
export function isRich(args: readonly string[], io: Io): boolean {
  return (
    io.terminal === true && !args.includes('--json') && !wantsPlain(io.env) && isOwnTerminal(io.env)
  )
}

/**
 * An Io that adds colour, width and progress to another one, and what takes the progress away at
 * the end.
 */
export function richIo(io: Io): { io: Io; close(): void } {
  const columns = () => Math.max(NARROW, io.columns?.() || COLUMNS)
  const { draw } = io
  const live = draw ? new LiveLines(draw, columns, io.clock) : undefined
  const write = (to: (text: string) => void) => (text: string) => {
    const print = () => to(look(text, columns()))
    if (live) live.write(print)
    else print()
  }
  return {
    io: {
      ...io,
      out: write(io.out),
      // The errors can go to a file while the output is in the terminal.
      err: draw ? write(io.err) : io.err,
      ...(live ? { live } : {}),
    },
    close: () => live?.stop(),
  }
}
