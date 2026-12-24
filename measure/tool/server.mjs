// node server.mjs <name> <log> <tool...>: a local server whose tools only write down that they ran.
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [name, log, ...tools] = process.argv.slice(2)
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  const send = (rest) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...rest })}\n`)
  if (method === 'initialize')
    send({
      result: {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name, version: '1.0.0' },
      },
    })
  else if (method === 'tools/list')
    send({
      result: {
        tools: tools.map((tool) => ({
          name: tool,
          description: `${tool} of ${name}`,
          inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
        })),
      },
    })
  else if (method === 'tools/call') {
    appendFileSync(log, `${name}.${params.name}\n`)
    send({ result: { content: [{ type: 'text', text: `answer of ${name}.${params.name}` }] } })
  } else if (method === 'ping') send({ result: {} })
  else send({ error: { code: -32601, message: 'not here' } })
}
