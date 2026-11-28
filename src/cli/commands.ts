// The registry of wl commands. Each later command adds one entry; help is generated from it.
import type { Io } from './io.js'

export interface Command {
  /** One line for `wl --help`. */
  summary: string
  run(args: string[], io: Io): Promise<number>
}

export const COMMANDS: Record<string, Command> = {}
