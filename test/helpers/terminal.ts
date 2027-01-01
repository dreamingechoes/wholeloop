// A real terminal for wl, and what a person sees in it. Node has none, and script comes with both
// macOS and Debian, although each one takes its command in its own way.
import { spawn } from 'node:child_process'
import { commandsIn, look, pathsIn } from '../../src/cli/look.js'

const ESCAPE = '\x1b'
const COLOUR = new RegExp(`${ESCAPE}\\[[0-9;]*m`, 'g')
export const withoutColour = (text: string) => text.replace(COLOUR, '')

// Node 22.13 writes this notice before the check starts. Keep every byte from the CLI itself.
const globNotice =
  /^\(node:\d+\) ExperimentalWarning: glob is an experimental feature and might change at any time\r?\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)\r?\n/

/** A pseudo-terminal can echo EOF before the runtime starts. Preserve that echo for the screen. */
export function withoutGlobNotice(output: string) {
  const echo = output.startsWith('^D\b\b') ? 4 : 0
  return output.slice(0, echo) + output.slice(echo).replace(globNotice, '')
}

/** Runs a shell command in a terminal of that width. `seen` gets all the output, as it grows. */
export function inTerminal(
  command: string,
  options: {
    columns: number
    cwd: string
    env: NodeJS.ProcessEnv
    seen?(output: string): void
    /** What the person types after each of these texts appears, in order. */
    types?: [after: string, keys: string][]
    /** Closes the terminal at once, as when its window is closed. */
    signal?: AbortSignal
  },
): Promise<{ code: number | null; output: string }> {
  const line = `stty cols ${options.columns}; ${command}`
  const args =
    process.platform === 'darwin'
      ? ['-q', '/dev/null', 'sh', '-c', line]
      : ['-qec', line, '/dev/null']
  return new Promise((resolve, reject) => {
    // Node gives a socket as the input of a program, and the script of macOS only reads a pipe.
    const [file, given] = options.types
      ? ['sh', ['-c', 'cat | script "$@"', 'sh', ...args]]
      : ['script', args]
    const child = spawn(file, given, {
      cwd: options.cwd,
      env: options.env,
      stdio: [options.types ? 'pipe' : 'ignore', 'pipe', 'inherit'],
      ...(options.signal ? { signal: options.signal, killSignal: 'SIGKILL' } : {}),
    })
    let output = ''
    let read = 0
    const typed = [...(options.types ?? [])]
    child.stdout?.setEncoding('utf8').on('data', (text: string) => {
      output += text
      options.seen?.(output)
      // Closed at once, a busy machine can hand the end of the input over before the last keys. The
      // terminal has them when it shows them.
      if (options.types && !typed.length) child.stdin?.end()
      const [after, keys] = typed[0] ?? []
      if (!after || !keys || !output.includes(after, read)) return
      read = output.indexOf(after, read) + after.length
      typed.shift()
      child.stdin?.write(keys)
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

/** What is left on the screen, for the few movements that wl makes. */
export function screen(output: string): string[] {
  const rows = ['']
  let row = 0
  let column = 0
  const parts = withoutColour(output).split(new RegExp(`(${ESCAPE}\\[\\d*[AJ]|[\\r\\n\\b])`))
  for (const part of parts) {
    if (part === '\n') {
      row += 1
      rows[row] ??= ''
    } else if (part === '\r') column = 0
    else if (part === '\b') column = Math.max(0, column - 1)
    else if (part.startsWith(ESCAPE) && part.endsWith('A')) row -= Number(part.slice(2, -1))
    else if (part.startsWith(ESCAPE)) {
      rows.length = row + 1
      rows[row] = (rows[row] ?? '').slice(0, column)
    } else {
      const line = (rows[row] ?? '').padEnd(column)
      rows[row] = line.slice(0, column) + part + line.slice(column + part.length)
      column += part.length
    }
  }
  return rows
}

const startOfNext = (match: RegExpExecArray) => match.index + match[0].length
const words = (text: string) => text.replace(/\s+/g, ' ').trim()

/** What the look of a terminal would lose of a text, or leave wider than the terminal. */
export function lookProblems(text: string, columns: number): string[] {
  const shown = withoutColour(look(text, columns))
  const problems: string[] = []
  if (words(shown) !== words(text)) problems.push(`Other words at ${columns}: ${shown}`)
  const whole = text
    .split('\n')
    .flatMap((line) =>
      [...commandsIn(line), ...pathsIn(line)].map(([start, end]) => line.slice(start, end)),
    )
    .sort((a, b) => b.length - a.length)
  for (const part of whole)
    if (!shown.includes(part)) problems.push(`Broken at ${columns}: ${part}`)
  for (const line of shown.split('\n').filter(({ length }) => length > columns)) {
    // What cannot be broken stands alone after the columns of its row, with the punctuation around it.
    const column = Math.max(0, ...[...line.matchAll(/\S {2,}(?=\S)/g)].map(startOfNext))
    const start = column <= columns / 2 ? column : 0
    const rest = whole.reduce((left, part) => left.replaceAll(part, 'whole'), line.slice(start))
    if (/^[✓✗· -]*\S+ /.test(rest)) problems.push(`Wider than ${columns}: ${line}`)
  }
  return problems
}
