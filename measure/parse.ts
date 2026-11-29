// Turns a Claude Code stream-json transcript into the numbers M1 is judged by. Pure: it takes
// the events with their arrival times and never trusts the model's text for whether a step ended.
export interface TimedEvent {
  atMs: number
  event: Record<string, unknown>
}

export interface StreamReport {
  toolCalls: number
  workerToolCalls: number
  tools: string[]
  visibleTextBlocks: number
  firstQuestionMs: number | null
  tokens: { input: number; output: number; cacheRead: number; cacheCreation: number } | null
  denials: string[]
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
