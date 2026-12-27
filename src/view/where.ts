// The lines of a change that a person needs to decide about it (#687). The place is the one that a
// finding or an output names. When nothing names one there is no guess, and the files are listed.
import { git } from '../shared/git.js'
import type { ViewWork } from './report.js'

type Where = NonNullable<NonNullable<ViewWork['ask']>['where']>
type Line = Where['lines'][number]
export interface Place {
  file: string
  line?: number
}

/** Enough to see one mistake, and little enough to be read on the page. */
const MOST = 40
/** One line can be a whole file that a tool wrote. */
const WIDE = 300
/** Around a line that the change did not touch. */
const AROUND = 6

/** The files between two commits. A file that moved counts as two. */
export const changedPaths = (root: string, from: string, to: string): string[] =>
  git(root, ['diff', '--name-only', '--no-renames', '-z', from, to]).split('\0').filter(Boolean)

/** The first file of the change that a text names, with the line that it says. */
export function placeIn(text: string, files: readonly string[]): Place | null {
  const found = files.flatMap((file) => {
    const at = text.indexOf(file)
    const before = text[at - 1] ?? ' '
    // report.js is also the end of other-report.js, and the start of report.json.
    const after = text.slice(at + file.length)
    return at < 0 || /[\w.-]/.test(before) || /^(?:[\w-]|\.\w)/.test(after) ? [] : [{ file, at }]
  })
  const [first] = found.sort((a, b) => a.at - b.at || b.file.length - a.file.length)
  if (!first) return null
  // file.js:18, file.js(18,4), and file.py", line 18
  const line = /^(?::|\(|",? line |, line )(\d+)/.exec(
    text.slice(first.at + first.file.length),
  )?.[1]
  return { file: first.file, ...(line ? { line: Number(line) } : {}) }
}

function diffLines(patch: string): Line[] {
  const lines: Line[] = []
  let next = 0
  for (const row of patch.split('\n')) {
    const start = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(row)?.[1]
    if (start) next = Number(start)
    else if (next === 0) continue
    else if (row.startsWith('-')) lines.push({ line: null, mark: 'removed', text: row.slice(1) })
    else if (row.startsWith('+') || row.startsWith(' ')) {
      const mark = row.startsWith('+') ? 'added' : 'same'
      lines.push({ line: next, mark, text: row.slice(1) })
      next += 1
    }
  }
  return lines
}

/**
 * The lines around a place, or null when they cannot be shown. A line that the change did not touch
 * is shown all the same.
 */
export function linesAt(root: string, from: string, to: string, place: Place): Where | null {
  const { file, line } = place
  const patch = git(root, [
    ...['--literal-pathspecs', 'diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3'],
    ...[from, to, '--', file],
  ])
  if (/^Binary files /m.test(patch)) return null
  let lines = diffLines(patch)
  const near = line === undefined ? 0 : lines.findIndex((one) => one.line === line)
  if (near < 0) {
    // The change did not touch it, and this is why it matters all the same.
    const whole = git(root, ['cat-file', 'blob', `${to}:${file}`]).split('\n')
    if (line === undefined || line > whole.length) return null
    const first = Math.max(0, line - 1 - AROUND)
    lines = whole
      .slice(first, line + AROUND)
      .map((text, index) => ({ line: first + index + 1, mark: 'same', text }))
  }
  if (!lines.length) return null
  const start = Math.max(0, Math.min(near - MOST / 2, lines.length - MOST))
  const shown = lines.length > MOST ? lines.slice(start, start + MOST) : lines
  const numbers = shown.flatMap(({ line }) => line ?? [])
  return {
    file,
    ...(numbers.length ? { from: numbers[0] as number, to: numbers.at(-1) as number } : {}),
    ...(line === undefined ? {} : { line }),
    lines: shown.map((one) => ({ ...one, text: one.text.slice(0, WIDE) })),
    ...(lines.length > MOST ? { cut: true as const } : {}),
  }
}
