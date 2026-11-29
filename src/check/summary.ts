// Picks the few lines of a failing check's output that explain the failure, so the agent can fix
// it in one more attempt without reading thousands of lines of log.
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences start with ESC.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
const DECORATION = /^[\s⎯─━═\-=*_.]*$/
const FAILURE_MARK = /^\s*(FAIL\b|×|✖|✗|✕|●|not ok\b)/
const DETAIL =
  /AssertionError|\bExpected\b|\bReceived\b|expected .+ to |!==|\berror TS\d+|\b(Type|Reference|Syntax|Range)?Error\b|\b\d+ failed\b|^ℹ fail [1-9]/i
const LOCATION = /[\w@./-]+\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|swift)(?::\d+){1,2}/
// Stack frames inside the runtime or dependencies say nothing about the project's own code.
const NOISE = /\bnode:internal\b|\(node:|node_modules\//
const CONTEXT_LINES = 3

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
