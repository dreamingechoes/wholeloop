// Turns a Claude Code stream-json transcript into the numbers M1 is judged by. Pure: it takes
// the events with their arrival times and never trusts the model's text for whether a step ended.
export interface TimedEvent {
  atMs: number
  event: Record<string, unknown>
}

/** How a shell command relates to the path the skills describe (#33). */
export type ShellClass = 'wl' | 'read-only' | 'other' | 'writes-file' | 'compound' | 'git-write'

/** Classes that mean the agent left the intended path. */
export const DEPARTURES: readonly ShellClass[] = ['writes-file', 'compound', 'git-write']

const READ_ONLY = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'grep',
  'rg',
  'find',
  'pwd',
  'wc',
  'od',
  'echo',
])
const GIT_READ = new Set(['status', 'log', 'diff', 'show', 'branch', 'rev-parse', 'ls-files'])
const GIT_WRITE =
  /\bgit\s+(?:-c\s+\S+\s+)*(?:switch|checkout|commit|rebase|stash|reset|push|merge|cherry-pick|add|restore)\b/

/**
 * Classifies one shell command. Quoted text is ignored first, so a semicolon or an arrow inside a
 * commit message or an echo does not count. A command in several classes takes the most serious.
 */
export function classifyShell(command: string): ShellClass {
  const bare = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
  if (/<<|\btee\b/.test(bare) || /(?:^|[^0-9&<>])>>?\s*(?!&|\/dev\/null)\S/.test(bare))
    return 'writes-file'
  if (GIT_WRITE.test(bare)) return 'git-write'
  const kinds = bare.split(/&&|\|\||;|\|/).map((part) => single(part.trim()))
  // Chained reads change nothing, so they count as reads. Any other chain bypasses the single
  // permission rule, or hides a wl call inside something else.
  if (kinds.length > 1)
    return kinds.every((kind) => kind === 'read-only') ? 'read-only' : 'compound'
  return kinds[0] ?? 'other'
}

function single(command: string): ShellClass {
  const [program = '', sub = ''] = command.split(/\s+/)
  if (program === 'wl') return 'wl'
  // sed prints a range with -n and only writes with -i, so -n alone is a read (#36).
  if (program === 'sed' && /(?:^|\s)-n\b/.test(command) && !/(?:^|\s)-i/.test(command))
    return 'read-only'
  if (READ_ONLY.has(program) || (program === 'git' && GIT_READ.has(sub))) return 'read-only'
  return 'other'
}

export interface StreamReport {
  toolCalls: number
  workerToolCalls: number
  tools: string[]
  visibleTextBlocks: number
  firstQuestionMs: number | null
  tokens: { input: number; output: number; cacheRead: number; cacheCreation: number } | null
  denials: string[]
  shell: Record<ShellClass, number>
  /** The commands that left the intended path, in order. */
  departures: string[]
  resultSeen: boolean
  isError: boolean
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

export function parseStream(events: readonly TimedEvent[]): StreamReport {
  const report: StreamReport = {
    toolCalls: 0,
    workerToolCalls: 0,
    tools: [],
    visibleTextBlocks: 0,
    firstQuestionMs: null,
    tokens: null,
    denials: [],
    shell: { wl: 0, 'read-only': 0, other: 0, 'writes-file': 0, compound: 0, 'git-write': 0 },
    departures: [],
    resultSeen: false,
    isError: false,
  }
  // Claude Code emits one event per content block under a shared message id, and may repeat a
  // block, so blocks are deduplicated individually; deduplicating by message would lose some.
  const seen = new Set<string>()
  for (const { atMs, event } of events) {
    if (
      event.type === 'assistant' &&
      object(event.message) &&
      Array.isArray(event.message.content)
    ) {
      const messageId = String(event.message.id)
      // Events from a sub-agent carry its parent tool call; their text never reaches the person.
      const nested = typeof event.parent_tool_use_id === 'string'
      for (const block of event.message.content) {
        if (!object(block)) continue
        const key =
          block.type === 'tool_use'
            ? `tool:${String(block.id)}`
            : `text:${messageId}:${String(block.text)}`
        if (seen.has(key)) continue
        seen.add(key)
        if (block.type === 'tool_use') {
          if (nested) report.workerToolCalls++
          else {
            report.toolCalls++
            report.tools.push(String(block.name))
            const command = object(block.input) ? block.input.command : undefined
            if (block.name === 'Bash' && typeof command === 'string') {
              const kind = classifyShell(command)
              report.shell[kind]++
              if (DEPARTURES.includes(kind)) report.departures.push(command)
            }
          }
        } else if (block.type === 'text' && !nested && typeof block.text === 'string') {
          report.visibleTextBlocks++
          if (report.firstQuestionMs === null && block.text.includes('?'))
            report.firstQuestionMs = atMs
        }
      }
    } else if (event.type === 'result') {
      report.resultSeen = true
      report.isError = event.is_error === true
      if (object(event.usage))
        report.tokens = {
          input: count(event.usage.input_tokens),
          output: count(event.usage.output_tokens),
          cacheRead: count(event.usage.cache_read_input_tokens),
          cacheCreation: count(event.usage.cache_creation_input_tokens),
        }
      if (Array.isArray(event.permission_denials))
        for (const denial of event.permission_denials)
          if (object(denial)) report.denials.push(String(denial.tool_name))
    }
  }
  return report
}
