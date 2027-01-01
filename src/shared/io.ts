// Commands receive their environment explicitly, so tests can run them without touching the real
// process, terminal or working directory.
import type { Clock } from './clock.js'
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
  /** Says this and gives the line that the person writes, or null at the end of the input. */
  line?(question: string): Promise<string | null>
  /** The same with only the input in a terminal, so that a decision can be asked when wl prints to a file. */
  confirm?(question: string): Promise<string | null>
  /** The project was invented and its script stands for the person. No option or variable sets this. */
  invented?: true
  /** wl runs the command itself, before a turn whose model decides which guide it reads (#583). */
  unattended?: true
  /** Only a command that waits reads it. Absent, waiting uses the system clock. */
  clock?: Clock
  /** Says that the installed wl is another one than this, once it is. Only the factory service looks. */
  updated?(): string | undefined
  /** The file of this wl, for the trial that starts it again as other processes (#688). */
  program?: string
}

/** The terminal keeps its own way of reading a line, so Ctrl+C still ends wl as it does anywhere. */
const readLine = (question: string, output: NodeJS.WriteStream = process.stdout) =>
  new Promise<string | null>((resolve) => {
    const { stdin } = process
    const end = (line: string | null) => {
      stdin.off('data', read).off('end', none).pause()
      resolve(line)
    }
    const read = (typed: Buffer) => end(typed.toString().trim())
    const none = () => end(null)
    output.write(question)
    stdin.on('data', read).on('end', none).resume()
  })

/**
 * The real terminal, folder and variables. `line` and `confirm` are only there when somebody can
 * answer, and that is how a command knows whether it can ask.
 */
export function processIo(): Io {
  return {
    cwd: process.cwd(),
    env: process.env,
    out: (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    terminal: Boolean(process.stdout.isTTY),
    columns: () => process.stdout.columns,
    ...(process.argv[1] ? { program: process.argv[1] } : {}),
    err: (text) => process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
    ...(process.stdin.isTTY && process.stdout.isTTY
      ? { line: (question: string) => readLine(question) }
      : {}),
    ...(process.stdin.isTTY && (process.stdout.isTTY || process.stderr.isTTY)
      ? {
          confirm: (question: string) =>
            readLine(question, process.stderr.isTTY ? process.stderr : process.stdout),
        }
      : {}),
    ...(process.stderr.isTTY ? { draw: (text: string) => void process.stderr.write(text) } : {}),
  }
}
