// Commands receive their environment explicitly, so tests can run them without touching the real
// process, terminal or working directory.
import type { Clock } from '../shared/clock.js'
import type { Live } from './progress.js'

export interface Io {
  cwd: string
  env: NodeJS.ProcessEnv
  out(text: string): void
  err(text: string): void
  /** Whether the output goes to a terminal and not to a file or another program. */
  terminal?: boolean
  /** The width of that terminal now, which can change while a command runs. */
  columns?(): number | undefined
  /** Writes to the error output as it is. Absent when that is not a terminal. */
  draw?(text: string): void
  /** Shows what a slow command is doing. Only a person's own terminal has it. */
  live?: Live
  /** Says this and waits for Enter. Anything else, or the end of the input, is a no. */
  key?(question: string): Promise<boolean>
  /** wl runs the command itself, before a turn whose model decides which guide it reads (#583). */
  unattended?: true
  /** Only a command that waits reads it. Absent, waiting uses the system clock. */
  clock?: Clock
}

/** The terminal keeps its own way of reading a line, so Ctrl+C still ends wl as it does anywhere. */
const enterKey = (question: string) =>
  new Promise<boolean>((resolve) => {
    const { stdin } = process
    const end = (yes: boolean) => {
      stdin.off('data', read).off('end', none).pause()
      resolve(yes)
    }
    const read = (typed: Buffer) => end(!typed.toString().trim())
    const none = () => end(false)
    process.stdout.write(question)
    stdin.on('data', read).on('end', none).resume()
  })

export function processIo(): Io {
  return {
    cwd: process.cwd(),
    env: process.env,
    out: (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    terminal: Boolean(process.stdout.isTTY),
    columns: () => process.stdout.columns,
    err: (text) => process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
    ...(process.stdin.isTTY && process.stdout.isTTY ? { key: enterKey } : {}),
    ...(process.stderr.isTTY ? { draw: (text: string) => void process.stderr.write(text) } : {}),
  }
}
