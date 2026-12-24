// Stands in for the model of each client. It asks for three tools, one after another, whatever the
// turn offers, so what the client refuses is seen without an account and without a token.
import { createServer, type ServerResponse } from 'node:http'

type Fields = Record<string, unknown>
const list = (value: unknown) => (Array.isArray(value) ? (value as Fields[]) : [])

export interface Asked {
  server: string
  tool: string
}

export async function standIn(calls: readonly Asked[]) {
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
    if (path.startsWith('/v1/messages') && !path.includes('count_tokens')) messages(json, response)
    else if (path.includes('/responses')) responses(json, response)
    else if (path.includes('/chat/completions')) completions(json, response)
    else response.setHeader('content-type', 'application/json').end('{"data":[],"input_tokens":1}')
  })
  const event = (response: ServerResponse, type: string, data: Fields) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)

  function messages(json: Fields, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.messages)
      .flatMap(({ content }) => list(content))
      .filter(({ type }) => type === 'tool_result').length
    // A title or a summary is asked for without tools.
    const call = list(json.tools).length ? calls[done] : undefined
    const usage = { input_tokens: 1, output_tokens: 1 }
    const message = { id: 'm', type: 'message', role: 'assistant', model: json.model, content: [] }
    event(response, 'message_start', { message: { ...message, stop_reason: null, usage } })
    event(response, 'content_block_start', {
      index: 0,
      content_block: call
        ? { type: 'tool_use', id: `t${done}`, name: `mcp__${call.server}__${call.tool}`, input: {} }
        : { type: 'text', text: '' },
    })
    event(response, 'content_block_delta', {
      index: 0,
      delta: call
        ? { type: 'input_json_delta', partial_json: '{"query":"limit"}' }
        : { type: 'text_delta', text: 'done' },
    })
    event(response, 'content_block_stop', { index: 0 })
    const stop_reason = call ? 'tool_use' : 'end_turn'
    event(response, 'message_delta', { delta: { stop_reason }, usage: { output_tokens: 1 } })
    event(response, 'message_stop', {})
    response.end()
  }

  function responses(json: Fields, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.input).filter(({ type }) => type === 'function_call_output').length
    const call = calls[done]
    event(response, 'response.created', { response: { id: 'r' } })
    event(response, 'response.output_item.done', {
      output_index: 0,
      item: call
        ? {
            ...{ type: 'function_call', id: `f${done}`, call_id: `c${done}`, name: call.tool },
            ...{ namespace: `mcp__${call.server}`, arguments: '{"query":"limit"}' },
          }
        : {
            ...{ type: 'message', id: 'm', role: 'assistant' },
            content: [{ type: 'output_text', text: 'done' }],
          },
    })
    const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
    event(response, 'response.completed', { response: { id: 'r', usage } })
    response.end()
  }

  function completions(json: Fields, response: ServerResponse) {
    response.setHeader('content-type', 'text/event-stream')
    const done = list(json.messages).filter(({ role }) => role === 'tool').length
    const call = list(json.tools).length ? calls[done] : undefined
    const chunk = (delta: Fields, finish_reason: string | null = null) =>
      response.write(
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: json.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      )
    const named = call && { name: `${call.server}_${call.tool}`, arguments: '{"query":"limit"}' }
    chunk(
      named
        ? {
            role: 'assistant',
            tool_calls: [{ index: 0, id: `c${done}`, type: 'function', function: named }],
          }
        : { role: 'assistant', content: 'done' },
    )
    chunk({}, call ? 'tool_calls' : 'stop')
    response.end('data: [DONE]\n\n')
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  return { port, offered, close: () => server.closeAllConnections() ?? server.close() }
}
