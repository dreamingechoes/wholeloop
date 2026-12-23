// Commands receive their environment explicitly, so tests can run them without touching the real
// process, terminal or working directory.
import type { Clock } from '../shared/clock.js'

export interface Io {
  cwd: string
  env: NodeJS.ProcessEnv
  out(text: string): void
  err(text: string): void
  /** Whether the output goes to a terminal and not to a file or another program. */
  terminal?: boolean
  /** Only a command that waits reads it. Absent, waiting uses the system clock. */
  clock?: Clock
}

export function processIo(): Io {
  return {
    cwd: process.cwd(),
    env: process.env,
    out: (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    terminal: Boolean(process.stdout.isTTY),
    err: (text) => process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
  }
}
