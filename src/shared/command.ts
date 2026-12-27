// What every command of wl gives, so that the registry can list it and the help can show it.
import type { Io } from './io.js'

/** Runs another command as the terminal does, for the one that shows what wl does. */
export type Wl = (args: string[], io: Io) => Promise<number>

export interface Command {
  /** One line for `wl --help`. */
  summary: string
  /** Every form of the command, for `wl <command> --help`. */
  usage: string[]
  /** `wl` is there for every command that a person or a client types. */
  run(args: string[], io: Io, wl?: Wl): Promise<number>
}
