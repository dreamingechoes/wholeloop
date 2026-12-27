// One place for exit codes and expected failures, so every command and every caller agrees on what
// each number means and every refusal ends with what to do next (#33).

/**
 * What each exit code means. Scripts and clients decide by them, so a number never changes its
 * meaning.
 */
export const EXIT = {
  ok: 0,
  negative: 1,
  usage: 2,
  refused: 3,
  unexpected: 4,
} as const

type ExitCode = (typeof EXIT)[keyof typeof EXIT]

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

/** How a refusal is printed everywhere: what happened, and then what to do. */
export function formatError(error: CliError): string {
  return `${error.message}\nNext: ${error.next}`
}

/**
 * A failure of a command wl ran, such as git, as a refusal with that command's last line, so the
 * person sees what went wrong and what to do instead of an unexpected failure (#68).
 */
export function asRefusal(error: unknown, next: string): CliError {
  if (error instanceof CliError) return error
  const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim()
  const lines = stderr.split('\n').map((line) => line.trim())
  // git ends with hints after the cause, so the cause is its last fatal or error line.
  const last = lines.filter((line) => /^(fatal|error):/.test(line)).at(-1) ?? lines.at(-1)
  const message = last || (error instanceof Error ? error.message.split('\n')[0] : String(error))
  return new CliError(`A command wl ran failed: ${message}`, EXIT.refused, next)
}
