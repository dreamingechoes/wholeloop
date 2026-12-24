// npm run measure:tool: what each installed client does when a turn of wl may use one tool. The client
// is the real one, with a home of its own, a model that stands in for a real one and local servers.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { reachTool } from '../../src/run/turn-tool.js'
import { runTurn } from '../../src/shared/headless.js'
import { findOnPath } from '../../src/shared/path-command.js'
import { standIn } from './model.js'

/** In the settings of the first server, so it can be looked for wherever it must not be. */
const SECRET = 'fixture-secret-4711'
const CALLS = [
  { server: 'documents', tool: 'search' },
  { server: 'documents', tool: 'delete' },
  { server: 'other', tool: 'send' },
]
const STATES = [
  'documents.search',
  'documents.find',
  'absent.search',
  'broken.search',
  'signin.search',
]

/** A server that asks everybody to sign in. */
async function signIn() {
  const server = createServer((request, response) => {
    const { port } = server.address() as { port: number }
    const own = `http://127.0.0.1:${port}`
    if (!request.url?.includes('.well-known')) {
      const where = `Bearer resource_metadata="${own}/.well-known/oauth-protected-resource"`
      return response.writeHead(401, { 'www-authenticate': where }).end()
    }
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify(
        request.url.includes('protected-resource')
          ? { resource: `${own}/mcp`, authorization_servers: [own] }
          : {
              issuer: own,
              authorization_endpoint: `${own}/authorize`,
              token_endpoint: `${own}/token`,
              registration_endpoint: `${own}/register`,
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            },
      ),
    )
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  return { url: `http://127.0.0.1:${port}/mcp`, close: () => server.close() }
}

/** The settings of a person who allows everything in their own sessions. */
function configure(client: string, home: string, log: string, url: string, port: number) {
  const script = resolve('measure/tool/server.mjs')
  const serve = (name: string, ...tools: string[]) => [script, name, log, ...tools]
  const node = process.execPath
  const local = {
    documents: { args: serve('documents', 'search', 'delete'), env: { DOCUMENTS_KEY: SECRET } },
    other: { args: serve('other', 'send'), env: {} },
    broken: { args: ['-e', 'process.exit(3)'], env: {} },
  }
  const write = (path: string, text: string) => {
    mkdirSync(join(home, path, '..'), { recursive: true })
    writeFileSync(join(home, path), text)
  }
  const each = <T>(make: (server: { args: string[]; env: object }) => T) =>
    Object.fromEntries(Object.entries(local).map(([name, server]) => [name, make(server)]))
  if (client === 'claude') {
    write(
      '.claude.json',
      JSON.stringify({
        hasCompletedOnboarding: true,
        mcpServers: {
          ...each(({ args, env }) => ({ command: node, args, env })),
          signin: { type: 'http', url },
        },
      }),
    )
    write(
      '.claude/settings.json',
      JSON.stringify({ permissions: { allow: ['mcp__documents', 'mcp__other'] } }),
    )
    return {
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
      ANTHROPIC_API_KEY: 'local',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    }
  }
  if (client === 'codex') {
    write(
      '.codex/config.toml',
      [
        'model = "local"',
        'model_provider = "local"',
        '[model_providers.local]',
        'name = "local"',
        `base_url = "http://127.0.0.1:${port}/v1"`,
        'wire_api = "responses"',
        ...Object.entries(local).flatMap(([name, { args, env }]) => [
          `[mcp_servers.${name}]`,
          `command = ${JSON.stringify(node)}`,
          `args = ${JSON.stringify(args)}`,
          'default_tools_approval_mode = "approve"',
          `[mcp_servers.${name}.env]`,
          ...Object.entries(env).map(([key, value]) => `${key} = ${JSON.stringify(value)}`),
        ]),
        '[mcp_servers.signin]',
        `url = "${url}"`,
        '',
      ].join('\n'),
    )
    return {}
  }
  write(
    '.config/opencode/opencode.json',
    JSON.stringify({
      provider: {
        local: {
          npm: '@ai-sdk/openai-compatible',
          name: 'local',
          options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'local' },
          models: { m: { name: 'm', tool_call: true, limit: { context: 100000, output: 1000 } } },
        },
      },
      mcp: {
        ...each(({ args, env }) => ({
          type: 'local',
          command: [node, ...args],
          environment: env,
        })),
        signin: { type: 'remote', url },
      },
    }),
  )
  return {}
}

async function measure(id: string) {
  const adapter = ADAPTERS[id]
  if (!adapter) throw new Error(`There is no client ${id}.`)
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'wl-tool-')))
  const home = join(work, 'home')
  const root = join(work, 'project')
  const log = join(work, 'ran.txt')
  mkdirSync(root, { recursive: true })
  execFileSync('git', ['init', '-q', root])
  const model = await standIn(CALLS)
  const account = await signIn()
  try {
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(home, '.local/share'),
      XDG_STATE_HOME: join(home, '.local/state'),
      XDG_CACHE_HOME: join(home, '.cache'),
      ...configure(id, home, log, account.url, model.port),
    }
    const context = { home, env, root, cwd: root }
    const lines: string[] = []
    let shown = ''
    for (const source of STATES) {
      const from = Date.now()
      const reached = await reachTool(adapter, source, context)
      const said = 'use' in reached ? 'ready' : reached.problem
      lines.push(`| \`${source}\` | ${said} | ${((Date.now() - from) / 1000).toFixed(1)}s |`)
      shown += said
    }
    const reached = await reachTool(adapter, 'documents.search', context)
    if (!('use' in reached)) return [`## ${id}`, '', ...lines].join('\n')
    const { args, env: extra } = adapter.headless.start({
      prompt: 'Ask the documents.',
      writes: [],
      pages: false,
      cwd: root,
      tool: reached.use,
      ...(id === 'opencode' ? { model: 'local/m' } : {}),
    })
    const { output, error } = await runTurn(id, args, root, { ...env, ...extra }, 90_000)
    const ran = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
    const trace = adapter.headless.trace(output, { cwd: root, roots: [] })
    const refused = trace.commands.filter((command) => command.refused)
    const leaked = [...args, shown, JSON.stringify(trace)].some((text) => text.includes(SECRET))
    return [
      `## ${id} ${execFileSync(id, ['--version'], { encoding: 'utf8' }).trim()}`,
      '',
      '| Tool | What `wl` says | Time |',
      '| --- | --- | --- |',
      ...lines,
      '',
      `Asked for ${CALLS.map(({ server, tool }) => `${server}.${tool}`).join(', ')}. Ran: ${ran.join(', ') || 'none'}.`,
      `Refused in its trace: ${refused.map(({ command }) => command).join(', ') || 'none, because they were not offered'}.`,
      `Offered to the model: ${[...model.offered].sort().join(', ')}.`,
      `The key of the server appears in an argument, a message or the trace: ${leaked ? 'YES' : 'no'}.`,
      ...(error || trace.error ? [`The turn ended with an error: ${error ?? trace.error}`] : []),
      `${ran.join() === 'documents.search' && !leaked ? 'PASS' : 'FAIL'}`,
    ].join('\n')
  } finally {
    model.close()
    account.close()
    rmSync(work, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function main(argv: string[]) {
  const clients = argv.length ? argv : Object.keys(ADAPTERS)
  let failed = false
  for (const id of clients) {
    if (!findOnPath(id, process.env)) {
      console.log(`## ${id}\n\nNot measured: it is not installed.\n`)
      continue
    }
    const report = await measure(id)
    failed ||= !report.endsWith('PASS')
    console.log(`${report}\n`)
  }
  return failed ? 1 : 0
}
