// Answers a question about its connections as each client does. WHOLELOOP_TEST_SERVERS has the state of each
// server, and every start is written down with the process that wl has to end.
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename } from 'node:path'
import { createInterface } from 'node:readline'

const { env } = process
const client = basename(process.argv[1]).replace(/-slow$/, '')
const args = process.argv.slice(2)
const servers = Object.entries(JSON.parse(env.WHOLELOOP_TEST_SERVERS ?? '{}'))
const SAID = 'refused with key fixture-secret-4711 at https://internal.invalid'
appendFileSync(
  env.WHOLELOOP_TEST_TOOL_LOG,
  `${JSON.stringify({ client, args, pid: process.pid, api: env.ANTHROPIC_BASE_URL })}\n`,
)
const stay = () => setInterval(() => {}, 1000)
if (env.WHOLELOOP_TEST_TOOL === 'silent') stay()
else if (env.WHOLELOOP_TEST_TOOL === 'gone') process.exit(1)
else if (client === 'claude') {
  const status = { ready: 'connected', signin: 'needs-auth', failed: 'failed' }
  const tools = servers.flatMap(([name, state]) =>
    state === 'ready' ? [`mcp__${name}__search`, `mcp__${name}__delete`] : [],
  )
  const mcp_servers = servers.map(([name, state]) => ({ name, status: status[state] }))
  console.log(JSON.stringify({ type: 'system', subtype: 'init', tools, mcp_servers, error: SAID }))
  stay()
} else if (client === 'codex') {
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method } = JSON.parse(line)
    if (method === 'initialize') console.log(JSON.stringify({ id, result: {} }))
    if (method !== 'mcpServerStatus/list') continue
    const data = servers.map(([name, state]) => ({
      name,
      tools: state === 'ready' ? { search: {}, delete: {} } : {},
      toolsError: state === 'ready' ? null : SAID,
      authStatus: state === 'signin' ? 'notLoggedIn' : 'unsupported',
    }))
    console.log(JSON.stringify({ id, result: { data } }))
  }
} else {
  const status = { ready: 'connected', signin: 'needs_auth', failed: 'failed' }
  let asked = 0
  const server = createServer((request, response) => {
    const known = request.headers.authorization === `Basic ${btoa('opencode:fixture-password')}`
    // As the client does, the first answer comes before any connection is made.
    const data = servers.map(([name, state]) => ({
      name,
      status: { status: status[state], error: SAID },
    }))
    response.writeHead(known ? 200 : 401, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ data: asked++ ? data : [] }))
  })
  server.listen(0, '127.0.0.1', () => {
    console.log(`server listening on http://127.0.0.1:${server.address().port}`)
    console.log('server password fixture-password')
  })
}
