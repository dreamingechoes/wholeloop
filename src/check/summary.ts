// Picks the few lines of a failing check's output that explain the failure, so the agent can fix
// it in one more attempt without reading thousands of lines of log.
import { ANSI } from '../shared/text.js'

const DECORATION = /^[\s⎯─━═\-=*_.]*$/
const FAILURE_MARK = /^\s*(FAIL\b|×|✖|✗|✕|●|not ok\b)/
const DETAIL =
  /AssertionError|\bExpected\b|\bReceived\b|expected .+ to |!==|\berror TS\d+|\b(Type|Reference|Syntax|Range)?Error\b|\b\d+ failed\b|^ℹ fail [1-9]/i
const LOCATION = /[\w@./-]+\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|swift)(?::\d+){1,2}/
// Stack frames inside the runtime or dependencies say nothing about the project's own code.
const NOISE = /\bnode:internal\b|\(node:|node_modules\//
const CONTEXT_LINES = 3

/**
 * The first lines of a long output that tell why it failed, each one once. When none looks like a
 * cause, the end of the output.
 */
export function relevantLines(output: string, max = 20): string[] {
  const lines = output
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
  const picked: string[] = []
  const seen = new Set<string>()
  // The cause often follows the marker on the next lines, as in Jest's configuration errors.
  let context = 0
  for (const line of lines) {
    if (!line.trim() || DECORATION.test(line) || NOISE.test(line)) continue
    const marked = FAILURE_MARK.test(line)
    const relevant = marked || DETAIL.test(line) || LOCATION.test(line)
    if (!relevant && context === 0) continue
    context = marked ? CONTEXT_LINES : Math.max(context - 1, 0)
    const key = line.trim()
    if (seen.has(key)) continue
    seen.add(key)
    picked.push(line.trim())
  }
  if (picked.length) return picked.slice(0, max)
  return lines.filter((line) => line.trim() && !DECORATION.test(line)).slice(-max)
}

const SOURCE = /[\w@./-]*[\w-]\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|swift)\b/
const ERROR = /\b\w*Error\b|\berror(?: TS\d+)?:|\bcannot\b/i

/** The file that failed and the first line of its error, for a message of one line. */
export function failureCause(output: string): string {
  // What passed says nothing about the failure, and it names files too.
  const lines = output
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^[✔✓]|^ok\b|\bPASSED\b/.test(line) && !NOISE.test(line))
  const error = lines.find((line) => ERROR.test(line))
  const file = lines.map((line) => SOURCE.exec(line)?.[0]).find(Boolean)
  // The checkout of a trial is gone when somebody reads this.
  const named = file?.replace(/^.*wl-sensitivity-\w+\/base\//, '')
  return [named, error?.slice(0, 160)].filter(Boolean).join(', ')
}
