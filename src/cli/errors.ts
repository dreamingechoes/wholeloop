// One place for exit codes and expected failures, so every command and every caller agrees on what
// each number means and every refusal ends with what to do next (#33).
export const EXIT = {
  ok: 0,
  negative: 1,
  usage: 2,
  refused: 3,
  unexpected: 4,
} as const

export type ExitCode = (typeof EXIT)[keyof typeof EXIT]

/**
 * An expected failure. `next` is one action: a wl command, "Ask the person …", or a short step
 * for the agent. It is required, so no refusal can leave the agent to improvise.
 */
export class CliError extends Error {
  constructor(
    message: string,
    readonly code: ExitCode,
    readonly next: string,
  ) {
    super(message)
  }
}

/** A usage error, whose next step is the command's correct form. */
export function usageError(problem: string, usage: string): CliError {
  return new CliError(problem, EXIT.usage, `run it as ${usage}`)
}

export function formatError(error: CliError): string {
  return `${error.message}\nNext: ${error.next}`
}
