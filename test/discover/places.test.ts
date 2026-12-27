// The places that a research can ask: how they are named, chosen, asked and compared with the records
// of each client.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { askedInTurn } from '../../src/discover/asked.js'
import { placeOf } from '../../src/discover/places.js'
import { repoRoot } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'export-limits'
const QUESTION = 'Why do exports stop at a thousand rows?'
type Call = { tool: string; failed?: boolean }
let calls = 0
const nextCall = () => `call-${++calls}`

const brief = (findings: string[]) => `---
slug: ${SLUG}
type: brief
---
# ${QUESTION}

## Question
${QUESTION}

## Answer
It was decided so.

## Findings
${findings.map((finding) => `- ${finding}`).join('\n')}

## Unknowns
None known.
`
const FILE = 'Rows are cut. Source: export.js:1'
const DECIDED = 'It was a decision. Source: decisions, "Export limits", 2026-11-12'

/** Each client writes a call and its result in a record of its own. */
const CLIENTS = {
  claude: (home: string, root: string) => ({
    env: { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' },
    settings: join(home, '.claude.json'),
    servers: (names: string[]) => ({ mcpServers: Object.fromEntries(names.map((n) => [n, {}])) }),
    record(calls: Call[]) {
      const file = join(home, 'projects', projectFolder(root), 'talk.jsonl')
      mkdirSync(dirname(file), { recursive: true })
      const timestamp = new Date().toISOString()
      const lines = [
        { type: 'user', timestamp, message: { content: 'Go on.' } },
        ...calls.flatMap(({ tool, failed }) => {
          const id = nextCall()
          const name = tool === 'web' ? 'WebFetch' : `mcp__${tool.replace('.', '__')}`
          return [
            {
              type: 'assistant',
              message: { content: [{ type: 'tool_use', id, name, input: {} }] },
            },
            {
              type: 'user',
              message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!failed }] },
            },
          ].map((line) => ({ ...line, timestamp }))
        }),
      ]
      appendFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
    },
  }),
  codex: (home: string, root: string) => ({
    env: { CODEX_HOME: home, CODEX_THREAD_ID: 'talk' },
    settings: join(home, 'config.toml'),
    servers: (names: string[]) =>
      names.map((name) => `[mcp_servers.${name}]\ncommand = "x"\n`).join(''),
    record(calls: Call[]) {
      const file = join(home, 'sessions', 'rollout-talk.jsonl')
      mkdirSync(dirname(file), { recursive: true })
      const timestamp = new Date().toISOString()
      const line = (type: string, payload: object) =>
        appendFileSync(file, `${JSON.stringify({ timestamp, type, payload })}\n`)
      if (!existsSync(file)) line('session_meta', { id: 'talk', cwd: root })
      line('event_msg', { type: 'user_message', message: 'Go on.' })
      for (const { tool, failed } of calls) {
        if (tool === 'web') {
          line('response_item', { type: 'web_search_call', id: 'w' })
          continue
        }
        const [server, name] = tool.split('.')
        const status = failed ? 'failed' : 'completed'
        const item = { type: 'McpToolCall', id: nextCall(), server, tool: name, status }
        line('event_msg', { type: 'item_completed', started_at_ms: Date.now(), item })
      }
    },
  }),
  opencode: (home: string, root: string) => ({
    env: {
      OPENCODE_DB: join(home, 'opencode.db'),
      OPENCODE_SESSION_ID: 'talk',
      OPENCODE_CONFIG_DIR: home,
    },
    settings: join(home, 'opencode.json'),
    servers: (names: string[]) => ({ mcp: Object.fromEntries(names.map((n) => [n, {}])) }),
    record(calls: Call[]) {
      const db = new DatabaseSync(join(home, 'opencode.db'))
      db.exec(`CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE IF NOT EXISTS session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);`)
      db.prepare('INSERT OR IGNORE INTO session_v2 VALUES (?, NULL, ?)').run('talk', root)
      const now = Date.now()
      const add = (type: string, data: object) =>
        db
          .prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)')
          .run(`${now}-${type}`, 'talk', type, now, now, JSON.stringify(data))
      add('user', { text: 'Go on.' })
      const content = calls.map(({ tool, failed }) => ({
        type: 'tool',
        id: nextCall(),
        name: tool === 'web' ? 'webfetch' : tool.replace('.', '_'),
        time: { created: now, completed: now },
        state: { status: failed ? 'error' : 'completed', input: {}, content: [] },
      }))
      add('assistant', { content })
      db.close()
    },
  }),
}
type Client = keyof typeof CLIENTS

async function project(client: Client | null = 'claude', bindings = true) {
  const repo = tempRepo({
    'export.js': 'module.exports = (rows) => rows.slice(0, 1000)\n',
    'usage.mjs': `const { WHOLELOOP_RESEARCH_QUERY: query } = process.env
if (query === 'fail') { console.log('a private answer'); process.exit(3) }
console.log('asked: ' + query)
`,
  })
  const root = repoRoot(repo) ?? repo
  const home = tempDir()
  const session = client ? CLIENTS[client](home, root) : null
  const store = tempDir()
  const env = { ...isolatedClientEnv(), HOME: home, WHOLELOOP_HOME: store, ...session?.env }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const bind = async (
    name: string,
    channel: string,
    source: string,
    about: string,
    ...to: string[]
  ) => {
    const bound = await wl(
      'config',
      'bind',
      `research.${name}`,
      channel,
      source,
      '--about',
      about,
      ...to,
    )
    expect(bound.code, bound.err).toBe(0)
  }
  if (bindings) {
    await bind('decisions', 'tool', 'documents.search', 'Product decisions')
    await bind(
      'support',
      'person',
      'Ask the support team',
      'What customers complain about',
      '--user',
    )
    await bind('usage', 'command', 'node usage.mjs', 'Weekly use of each feature')
  }
  const servers = (...names: string[]) => {
    const text = session?.servers(names) ?? ''
    if (session)
      writeFileSync(session.settings, typeof text === 'string' ? text : JSON.stringify(text))
  }
  servers('documents')
  const file = join(repo, '.wholeloop', 'work', SLUG, 'brief.md')
  return {
    wl,
    env,
    root,
    file,
    servers,
    start: (...args: string[]) => wl('discover', 'start', SLUG, QUESTION, ...args),
    record(...calls: Call[]) {
      // Only what comes after the start of the question counts, and both can fit in one millisecond.
      const started = Date.now()
      while (Date.now() === started);
      session?.record(calls)
    },
    async finish(...findings: string[]) {
      writeFileSync(file, brief(findings))
      return wl('discover', 'finish', SLUG)
    },
    state: () => findRun(store, root, SLUG),
    stored: () => readRunFile(store, findRun(store, root, SLUG)?.id ?? '', 'brief.md'),
    events: () => readRun(store, findRun(store, root, SLUG)?.id ?? ''),
  }
}

it('lists the bound places with what each one is for and how it is asked', async () => {
  const f = await project()
  expect((await f.start()).out).toContain(`Sources:
  repository
  web
  decisions   Product decisions (documents.search)
  support     What customers complain about (ask the person: Ask the support team)
  usage       Weekly use of each feature (wl discover ask ${SLUG} usage "<query>")
Next:`)
  expect((await f.wl('config', 'show')).out).toContain(
    'research.decisions: client-tool · documents.search · for Product decisions',
  )
})

it('says which place this client cannot reach', async () => {
  const f = await project()
  f.servers('calendar')
  expect((await f.start()).out).toContain(
    'Not in this client: decisions (documents.search is not in its settings)\n',
  )
})

it.each([
  ['research.usage', ['command', 'node usage.mjs'], 'Say what this source is for with --about'],
  ['research.web', ['person', 'Ask', '--about', 'x'], 'Every research has web already'],
  ['research.usage', ['tool', 'search', '--about', 'x'], 'Name the tool as server.tool'],
  [
    'research.usage',
    ['repository-skill', 'x', '--about', 'x'],
    'Use a tool, a command or a person',
  ],
  [
    'research.a',
    ['tool', 'a.b', '--about', 'x', '--args', '{}', '--value', '$'],
    'takes no --args',
  ],
  ['prd.import', ['person', 'Ask', '--about', 'x'], '--about belongs to a source of research'],
])('refuses the binding %s %s', async (point, args, message) => {
  const f = await project(null, false)
  const { code, err } = await f.wl('config', 'bind', point, ...args)
  expect(code).toBe(2)
  expect(err).toContain(message)
})

it('uses only the chosen places, from the question or from the setting', async () => {
  const f = await project()
  const unknown = await f.start('--sources', 'repository,decision')
  expect(unknown.code).toBe(2)
  expect(unknown.err).toContain('Unknown source decision. Did you mean decisions?')
  expect(existsSync(f.file)).toBe(false)
  await f.wl('config', 'set', 'research-sources', 'repository,surveys')
  expect((await f.start()).err).toContain('Unknown source surveys in research-sources.')
  await f.wl('config', 'set', 'research-sources', 'repository,usage')
  const { out } = await f.start()
  expect(out).toMatch(/Sources:\n {2}repository\n {2}usage .+\nNext:/)
  expect(f.state()?.research?.sources?.map(({ name }) => name)).toEqual(['repository', 'usage'])
  f.record({ tool: 'web' })
  const refused = await f.finish(
    FILE,
    DECIDED,
    'A page says so. Source: https://example.com/limits',
  )
  expect(refused.code).toBe(3)
  expect(refused.err).toContain(
    `The source decisions is not one of the sources of this question, which are repository, usage: ${DECIDED}`,
  )
  expect(refused.err).toContain('The source web is not one of the sources of this question')
  expect((await f.finish(FILE)).out).toContain('Also used, and not one of its sources: web.')
})

it('asks a command with the query in a variable, and keeps its answer out of the record', async () => {
  const f = await project()
  await f.start()
  const query = `it's "$(touch ran)"; touch ran \`touch ran\``
  const asked = await f.wl('discover', 'ask', SLUG, 'usage', query)
  expect(asked.code, asked.err).toBe(0)
  expect(asked.out).toContain(`> asked: ${query}\n`)
  expect(existsSync(join(dirname(f.file), '..', '..', '..', 'ran'))).toBe(false)
  const failed = await f.wl('discover', 'ask', SLUG, 'usage', 'fail')
  expect(failed.code).toBe(1)
  expect(failed.out).toContain('usage did not answer: its command exited with 3.')
  expect(failed.out + failed.err).not.toContain('a private answer')
  expect(f.events().filter(({ type }) => type === 'discover.asked')).toMatchObject([
    { source: 'usage', answered: true },
    { source: 'usage', answered: false },
  ])
  expect(JSON.stringify(f.events())).not.toContain('asked:')
  for (const [name, way] of [
    ['decisions', 'ask it with your own tool documents.search.'],
    ['support', 'ask the person: Ask the support team.'],
    ['tickets', 'ask one of them'],
  ] as const) {
    const refused = await f.wl('discover', 'ask', SLUG, name, 'exports')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(way)
  }
})

it.each(['claude', 'codex', 'opencode'] as const)(
  'compares the findings with what %s recorded',
  async (client) => {
    const f = await project(client)
    f.servers('documents', 'calendar')
    await f.start()
    f.record()
    const never = await f.finish(FILE, DECIDED)
    expect(never.code).toBe(3)
    expect(never.err).toContain('The source decisions was never asked in this research')
    f.record({ tool: 'documents.search', failed: true })
    expect((await f.finish(FILE, DECIDED)).err).toContain(
      'The source decisions did not answer, so it goes to Unknowns',
    )
    f.record({ tool: 'documents.search' }, { tool: 'calendar.events' }, { tool: 'web' })
    const said = 'Customers ask for more. Source: support, today'
    const done = await f.finish(FILE, DECIDED, said)
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain('Sources: repository, web, decisions, support.\n')
    expect(done.out).toContain('Also used, and not one of its sources: calendar.events.')
    const text = readFileSync(f.file, 'utf8')
    expect(text).toContain(
      'sources: repository, web, decisions, support\nalso-used: calendar.events\n',
    )
    expect(f.stored()).toBe(text)
  },
)

it('says that the sources were not checked without readable records', async () => {
  const f = await project(null)
  await f.start()
  const never = await f.finish('Few use it. Source: usage, this week')
  // What wl ran itself is always known.
  expect(never.err).toContain('The source usage was never asked in this research')
  const done = await f.finish(FILE, DECIDED)
  expect(done.code, done.err).toBe(0)
  expect(done.out).toContain(
    'Sources: repository, decisions. Not checked, because the client keeps',
  )
  expect(readFileSync(f.file, 'utf8')).toContain('sources-checked: no')
})

it('says nothing about sources where none is bound', async () => {
  const f = await project('claude', false)
  expect((await f.start()).out).not.toContain('Sources')
  f.record({ tool: 'calendar.events' })
  const done = await f.finish(FILE, 'It was a decision. Source: decisions, last year')
  expect(done.code, done.err).toBe(0)
  expect(done.out).not.toContain('Sources')
  expect(readFileSync(f.file, 'utf8')).toBe(
    brief([FILE, 'It was a decision. Source: decisions, last year']),
  )
})

it.each([
  ['Source: decisions, "Export limits"', 'decisions'],
  ['Source: decisions "Export limits"', 'decisions'],
  ['Source: Decisions.', 'decisions'],
  ['Source: `decisions`: limits', 'decisions'],
  ['Source: decisions.md:3', undefined],
  ['Source: decisions of the team', undefined],
  ['Source: export.js:1', undefined],
])('reads the place of "%s"', (source, place) => {
  expect(placeOf(`It is so. ${source}`, ['decisions'])).toBe(place)
})

it('runs the example of the extension guide', async () => {
  const f = await project()
  const guide = readFileSync('docs/extending/research-source.md', 'utf8')
  const [, code = ''] = /```js\n(#![^\n]+\n\/\/ Prints the features[\s\S]+?)```/.exec(guide) ?? []
  const root = join(dirname(f.file), '..', '..', '..')
  mkdirSync(join(root, 'reports'))
  const features = [
    { name: 'Export to CSV', people: 40 },
    { name: 'Search', people: 90 },
  ]
  writeFileSync(join(root, 'reports', 'usage.json'), JSON.stringify({ week: '1 Dec', features }))
  writeFileSync(join(root, 'usage.mjs'), code)
  await f.start()
  const { out } = await f.wl('discover', 'ask', SLUG, 'usage', 'who uses the export?')
  expect(out).toContain('> Week of 1 Dec\n> Export to CSV: 40 people\nNext:')
})

it.each(Object.keys(CLIENTS) as Client[])(
  'knows from the records of %s whether a reader asked its one source',
  async (client) => {
    const f = await project(client)
    const since = Date.now() - 1000
    const asked = (name: string, channel?: 'tool' | 'command', source?: string) =>
      askedInTurn(
        { name, ...(channel ? { channel } : {}), ...(source ? { source } : {}) },
        { client, session: 'talk', since },
        [],
        f.env,
        f.root,
      )
    const decisions = () => asked('decisions', 'tool', 'documents.search')
    // A turn without any record is not known to have asked, or not to.
    expect(decisions()).toBe('unknown')
    f.record()
    expect(decisions()).toBe('never')
    expect(asked('web')).toBe('never')
    expect(asked('usage', 'command', 'node usage.mjs')).toBe('never')
    f.record({ tool: 'documents.delete' })
    expect(decisions()).toBe('never')
    f.record({ tool: 'documents.search', failed: true })
    expect(decisions()).toBe('failed')
    f.record({ tool: 'documents.search' }, { tool: 'web' })
    expect(decisions()).toBe('answered')
    expect(asked('web')).toBe('answered')
  },
)
