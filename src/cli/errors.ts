// One place for exit codes, so every command and every caller agrees on what each number means.
export const EXIT = {
  ok: 0,
  negative: 1,
  usage: 2,
  refused: 3,
  unexpected: 4,
} as const

export type ExitCode = (typeof EXIT)[keyof typeof EXIT]

/** An expected failure with a message that tells the person what to do next. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly code: ExitCode,
  ) {
    super(message)
  }
}
