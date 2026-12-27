// What every command of wl gives, so that the registry can list it and the help can explain it.
import type { Io } from './io.js'

/** Runs another command as the terminal does, for the one that shows what wl does. */
export type Wl = (args: string[], io: Io) => Promise<number>

/** What each option takes and decides, by its name without dashes, or a <placeholder> of the form. */
export type Explained = Readonly<Record<string, string>>

/** One way to call a command. It is explained once, beside the code that reads it. */
export interface Form {
  usage: string
  /** One sentence, for the list of forms and for the help of this one. */
  does: string
  /** What a person types to choose it, when its first words do not say it, as in `--board`. */
  name?: string
  /** The options that mean something else here than in the other forms. */
  options?: Explained
  /** What `--json` prints: the names of its schemas, without what all of them share. */
  schemas?: readonly string[]
  /** A real call. The reference shows what it prints, from an invented project. */
  example?: string
}

export interface Command {
  /** One line for `wl --help`. */
  summary: string
  forms: readonly Form[]
  /** The options of its forms. Those that mean the same in every command are in help.ts. */
  options?: Explained
  /** What it means that the command ends with 1, when it can. */
  negative?: string
  /** `wl` is there for every command that a person or a client types. */
  run(args: string[], io: Io, wl?: Wl): Promise<number>
}

/** Every form as it is written, for what only needs to know how a command is called. */
export const usageOf = ({ forms }: Pick<Command, 'forms'>): string[] =>
  forms.map(({ usage }) => usage)
