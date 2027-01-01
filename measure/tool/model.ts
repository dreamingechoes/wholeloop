// Stands in for the model of each client. It asks for the tools that it is told, one after another and
// whatever the turn offers, so what the client does is seen without an account and without a token.
import { createServer, type ServerResponse } from 'node:http'

type Fields = Record<string, unknown>
const list = (value: unknown) => (Array.isArray(value) ? (value as Fields[]) : [])

export interface Asked {
  server: string
  tool: string
}
/** A tool as the client names it, and what the model writes for it. */
export interface Step {
  name: string
  namespace?: string
  input: Fields
}
/** What it does next, from the request and from how many of its tools have answered. Text ends its turn. */
export type Script = (request: string, done: number) => Step | string | undefined

/** One tool of a server, as each protocol names it. */
const asksFor =
  (calls: readonly Asked[], name: (call: Asked) => Omit<Step, 'input'>): Script =>
  (_, done) => {
    const call = calls[done]
    return call && { ...name(call), input: { query: 'limit' } }
  }

export async function standIn(given: readonly Asked[] | Script, address = '127.0.0.1') {
  const script = (name: (call: Asked) => Omit<Step, 'input'>) =>
    typeof given === 'function' ? given : asksFor(given, name)
  const offered = new Set<string>()
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    const json = (body ? JSON.parse(body) : {}) as Fields
    const path = request.url ?? ''
    for (const tool of list(json.tools)) {
      const inner = list(tool.tools)
      const own = String(tool.name ?? (tool.function as Fields | undefined)?.name ?? tool.type)
      for (const name of inner.length ? inner.map((one) => `${own}/${one.name}`) : [own])
        offered.add(name)
    }
    if (path.startsWith('/v1/messages') && !path.includes('count_tokens'))
      messages(json, body, response)
    else if (path.includes('/responses')) responses(json, body, response)
    else if (path.includes('/chat/completions')) completions(json, body, response)
    else response.setHeader('content-type', 'application/json').end('{"data":[],"input_tokens":1}')
  })
  /** A tool to ask for, or what it says at the end of its turn. */
  const split = (next: Step | string | undefined) =>
    typeof next === 'string' ? { said: next } : { call: next, said: 'done' }
  const event = (response: ServerResponse, type: string, data: Fields) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)

  function messages(json: Fields, body: string, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.messages)
      .flatMap(({ content }) => list(content))
      .filter(({ type }) => type === 'tool_result').length
    const next = script(({ server, tool }) => ({ name: `mcp__${server}__${tool}` }))
    // A title or a summary is asked for without tools.
    const { call, said } = split(list(json.tools).length ? next(body, done) : undefined)
    const usage = { input_tokens: 1, output_tokens: 1 }
    const message = { id: 'm', type: 'message', role: 'assistant', model: json.model, content: [] }
    event(response, 'message_start', { message: { ...message, stop_reason: null, usage } })
    event(response, 'content_block_start', {
      index: 0,
      content_block: call
        ? { type: 'tool_use', id: `t${done}`, name: call.name, input: {} }
        : { type: 'text', text: '' },
    })
    event(response, 'content_block_delta', {
      index: 0,
      delta: call
        ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) }
        : { type: 'text_delta', text: said },
    })
    event(response, 'content_block_stop', { index: 0 })
    const stop_reason = call ? 'tool_use' : 'end_turn'
    event(response, 'message_delta', { delta: { stop_reason }, usage: { output_tokens: 1 } })
    event(response, 'message_stop', {})
    response.end()
  }

  function responses(json: Fields, body: string, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.input).filter(({ type }) => type === 'function_call_output').length
    const next = script(({ server, tool }) => ({ name: tool, namespace: `mcp__${server}` }))
    const { call, said } = split(next(body, done))
    event(response, 'response.created', { response: { id: 'r' } })
    event(response, 'response.output_item.done', {
      output_index: 0,
      item: call
        ? {
            ...{ type: 'function_call', id: `f${done}`, call_id: `c${done}`, name: call.name },
            ...(call.namespace ? { namespace: call.namespace } : {}),
            arguments: JSON.stringify(call.input),
          }
        : {
            ...{ type: 'message', id: 'm', role: 'assistant' },
            content: [{ type: 'output_text', text: said }],
          },
    })
    const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
    event(response, 'response.completed', { response: { id: 'r', usage } })
    response.end()
  }

  function completions(json: Fields, body: string, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.messages).filter(({ role }) => role === 'tool').length
    const next = script(({ server, tool }) => ({ name: `${server}_${tool}` }))
    const { call, said } = split(list(json.tools).length ? next(body, done) : undefined)
    const chunk = (delta: Fields, finish_reason: string | null = null) =>
      response.write(
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: json.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      )
    const named = call && { name: call.name, arguments: JSON.stringify(call.input) }
    chunk(
      named
        ? {
            role: 'assistant',
            tool_calls: [{ index: 0, id: `c${done}`, type: 'function', function: named }],
          }
        : { role: 'assistant', content: said },
    )
    chunk({}, call ? 'tool_calls' : 'stop')
    response.end('data: [DONE]\n\n')
  }

  await new Promise<void>((resolve) => server.listen(0, address, resolve))
  const { port } = server.address() as { port: number }
  return { port, offered, close: () => server.closeAllConnections() ?? server.close() }
}
