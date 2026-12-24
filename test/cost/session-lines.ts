// Lines of a client's session file, at seconds from one fixed moment.
export const T0 = Date.parse('2026-12-08T10:00:00Z')
export const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString()
const usage = (output: number) => ({
  input_tokens: 2,
  output_tokens: output,
  cache_creation_input_tokens: 1000,
  cache_read_input_tokens: 20000,
})
export const person = (seconds: number, content: unknown) => ({
  type: 'user',
  timestamp: at(seconds),
  message: { role: 'user', content },
})
export const agent = (seconds: number, id: string, output: number, tools = 0) => ({
  type: 'assistant',
  timestamp: at(seconds),
  message: {
    id,
    role: 'assistant',
    content: tools
      ? Array.from({ length: tools }, (_, n) => ({ type: 'tool_use', id: `${id}-${n}` }))
      : [{ type: 'text', text: 'Done.' }],
    usage: usage(output),
  },
})
export const lines = (entries: unknown[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`
