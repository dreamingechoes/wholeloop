// Feed the client's native records through learn. A message that repeats a result is no evidence.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { outputSchemas } from '../../src/contracts/output.js'
import { matches } from '../../src/contracts/validate.js'
import { toolValue } from '../../src/integrations/tool-value.js'
import { readMetrics } from '../../src/metrics/read.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const session = 'fixture-session'
const tool = 'fixture.read_count'
const args = { scope: 'demo' }
const result = { count: 0, unrelated: 'extra response text' }
const native = {
  claude: 'mcp__fixture__read_count',
  opencode: 'fixture_read_count',
}
const spec = `${SPEC}\n## Success\n- [ ] Signups improve — checked by metric "signups" at least 0\n`

async function fixture(client?: 'claude' | 'codex' | 'opencode') {
  const repo = tempRepo({ 'package.json': '{"scripts":{"test":"node --test"}}' })
  const store = tempDir()
  const home = tempDir()
  const db = join(home, 'opencode.db')
  const env = {
    HOME: home,
    PATH: process.env.PATH,
    WHOLELOOP_HOME: store,
    CLAUDE_CONFIG_DIR: join(home, 'claude'),
    CODEX_HOME: join(home, 'codex'),
    OPENCODE_CONFIG_DIR: home,
    OPENCODE_DB: db,
    ...(client === 'claude' ? { CLAUDE_CODE_SESSION_ID: session } : {}),
    ...(client === 'codex' ? { CODEX_THREAD_ID: session } : {}),
    ...(client === 'opencode' ? { OPENCODE_SESSION_ID: session } : {}),
  }
  const invoke = async (command: string[], inSession = true) => {
    const io = memoryIo(
      repo,
      inSession
        ? env
        : {
            ...env,
            CLAUDE_CODE_SESSION_ID: undefined,
            CODEX_THREAD_ID: undefined,
            OPENCODE_SESSION_ID: undefined,
          },
    )
    const code = await run(command, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  expect(
    (
      await invoke([
        'config',
        'bind',
        'metric.signups',
        'tool',
        tool,
        '--args',
        JSON.stringify(args),
        '--value',
        '$.count',
      ])
    ).code,
  ).toBe(0)
  expect((await invoke(['plan', 'start', SLUG, 'Trim titles'], false)).code).toBe(0)
  writeFileSync(specPath(repo, SLUG), spec)
  expect((await invoke(['plan', 'approve', SLUG], false)).code).toBe(0)
  const id = findRun(store, repo, SLUG)?.id ?? ''
  return { repo, home, store, db, env, invoke, events: () => readRun(store, id) }
}

function appendRecords(file: string, lines: unknown[]) {
  mkdirSync(dirname(file), { recursive: true })
  const jsonl = lines.map((line) => JSON.stringify(line)).join('\n')
  appendFileSync(file, `${jsonl}\n`)
}

function recordCall(
  f: Awaited<ReturnType<typeof fixture>>,
  client: 'claude' | 'codex' | 'opencode',
  call: string,
  time: number,
  input = args,
) {
  const at = new Date(time).toISOString()
  const completed = new Date(time + 1).toISOString()
  if (client === 'claude') {
    appendRecords(join(f.env.CLAUDE_CONFIG_DIR, 'projects', 'example', `${session}.jsonl`), [
      {
        type: 'assistant',
        timestamp: at,
        message: { content: [{ type: 'tool_use', name: native.claude, id: call, input }] },
      },
      {
        type: 'user',
        timestamp: completed,
        message: {
          content: [{ type: 'tool_result', tool_use_id: call, content: JSON.stringify(result) }],
        },
      },
    ])
  } else if (client === 'codex') {
    const file = join(f.env.CODEX_HOME, 'sessions', `rollout-${session}.jsonl`)
    appendRecords(file, [
      { timestamp: at, type: 'session_meta', payload: { id: session, cwd: f.repo } },
      {
        timestamp: completed,
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          started_at_ms: time,
          completed_at_ms: time + 1,
          item: {
            type: 'McpToolCall',
            id: call,
            server: 'fixture',
            tool: 'read_count',
            arguments: input,
            status: 'completed',
            result: { structuredContent: result },
          },
        },
      },
    ])
  } else {
    const db = new DatabaseSync(f.db)
    db.exec(
      'CREATE TABLE IF NOT EXISTS session_message (session_id TEXT, type TEXT, seq INTEGER, data TEXT)',
    )
    db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run(
      session,
      'assistant',
      time,
      JSON.stringify({
        content: [
          {
            type: 'tool',
            id: call,
            name: native.opencode,
            state: {
              status: 'completed',
              input,
              content: [{ type: 'text', text: JSON.stringify(result) }],
            },
            time: { created: time, completed: time + 1 },
          },
        ],
      }),
    )
    db.close()
  }
}

const baseline = ['learn', SLUG, '--baseline']
it.each(['claude', 'codex', 'opencode'] as const)(
  'observes the exact fresh native call in %s',
  async (client) => {
    const f = await fixture(client)
    recordCall(f, client, 'too-early', 1)
    const missing = await f.invoke(baseline)
    expect(missing.code, missing.err).toBe(3)
    expect(missing.err).toContain(`call ${tool} with {"scope":"demo"}`)
    const requested = f.events().find(({ type }) => type === 'integration.tool-requested')
    expect(requested?.session).toEqual({ client, id: session })
    const time = Date.parse(requested?.at ?? '')
    const stillMissing = await f.invoke(baseline)
    expect(stillMissing.err).toContain('No recorded call')
    recordCall(f, client, 'wrong-call', time + 10, { scope: 'other' })
    const wrong = await f.invoke(baseline)
    expect(wrong.err).toContain('other arguments (different scope)')
    expect(wrong.err).not.toContain('"scope":"other"')
    expect(f.events().filter(({ type }) => type.startsWith('metric.'))).toEqual([])
    recordCall(f, client, 'exact-call', time + 20)
    const read = await f.invoke([...baseline, '--json'])
    expect(read.code, read.err || read.out).toBe(0)
    const output = JSON.parse(read.out)
    const { schema, ...body } = output
    expect(schema).toBe('wholeloop/learn@1')
    expect(matches(outputSchemas['wholeloop/learn@1'], body)).toBe(true)
    expect(output.toolMetrics[0]).toMatchObject({
      value: 0,
      evidence: 'observed',
      channel: 'client-tool',
      call: { id: 'exact-call', session: { client, id: session }, excerpt: '0' },
    })
    expect(JSON.stringify(f.events())).not.toContain(result.unrelated)
    const status = await f.invoke(['status', '--json'])
    expect(JSON.parse(status.out).runs[0].toolMetrics).toEqual(output.toolMetrics)
    expect((await f.invoke([...baseline, '--json'])).code).toBe(3)
  },
)

it('binds a flag through the same options and validates extraction before writing config', async () => {
  const f = await fixture()
  const bind = ['config', 'bind', 'flag.checkout', 'tool', tool]
  const before = readFileSync(join(f.repo, '.wholeloop', 'config.json'), 'utf8')
  expect((await f.invoke([...bind, '--args', '[]', '--value', '$.count'])).code).toBe(2)
  expect((await f.invoke([...bind, '--args', '{}', '--value', 'no path'])).code).toBe(2)
  expect(readFileSync(join(f.repo, '.wholeloop', 'config.json'), 'utf8')).toBe(before)
  const bound = await f.invoke([
    ...bind,
    '--args',
    '{}',
    '--value',
    're:Exposure: (\\d+%)',
    '--json',
  ])
  expect(bound.code, bound.err).toBe(0)
  expect(JSON.parse(bound.out).integrations).toContainEqual({
    point: 'flag.checkout',
    channel: 'client-tool',
    source: tool,
    tool: { args: '{}', value: 're:Exposure: (\\d+%)' },
  })
  expect(toolValue('Exposure: 25%', 're:Exposure: (\\d+%)')).toEqual({ value: 25, unit: '%' })
  expect(toolValue('{"results":[{"exposure":17}]}', '$.results[0].exposure')).toEqual({ value: 17 })
})

it('requests the preview origin and keeps its observation separate from production', async () => {
  const f = await fixture('claude')
  const site = 'https://production.invalid'
  const origin = 'https://preview.invalid'
  const bind = await f.invoke([
    'config',
    'bind',
    'metric.signups',
    'tool',
    tool,
    '--args',
    JSON.stringify({ scope: site }),
    '--value',
    '$.count',
  ])
  expect(bind.code, bind.err).toBe(0)
  const state = findRun(f.store, f.repo, SLUG)
  if (!state) throw new Error('Expected the approved run.')
  const read = () =>
    readMetrics(
      { root: f.repo, store: f.store, run: state },
      {
        when: 'preview',
        cwd: f.repo,
        io: { env: f.env },
        preview: { site, origin },
        period: 'preview-head',
      },
    )
  await expect(read()).rejects.toMatchObject({
    next: `call ${tool} with {"scope":"${origin}"}, then run the same wl command again.`,
  })
  const request = f.events().find(({ type }) => type === 'integration.tool-requested')
  recordCall(f, 'claude', 'preview-call', Date.parse(request?.at ?? '') + 1, { scope: origin })
  await expect(read()).resolves.toMatchObject([{ when: 'preview', call: { id: 'preview-call' } }])
  expect((await f.invoke(baseline)).err).toContain(`call ${tool} with {"scope":"${site}"}`)
})

it('expands window placeholders within the exact requested MCP arguments', async () => {
  const f = await fixture('codex')
  const window = { start: '2026-12-01T10:00:00Z', end: '2026-12-02T10:00:00Z' }
  const bind = await f.invoke([
    'config',
    'bind',
    'metric.signups',
    'tool',
    tool,
    '--args',
    JSON.stringify({ scope: '{window-end}', start: '{window-start}' }),
    '--value',
    '$.count',
  ])
  expect(bind.code, bind.err).toBe(0)
  const state = findRun(f.store, f.repo, SLUG)
  if (!state) throw new Error('Expected the approved run.')
  const read = () =>
    readMetrics(
      { root: f.repo, store: f.store, run: state },
      {
        when: 'current',
        cwd: f.repo,
        io: { env: f.env },
        period: 'checkpoint-one',
        window,
      },
    )
  await expect(read()).rejects.toMatchObject({
    next: `call ${tool} with ${JSON.stringify({ scope: window.end, start: window.start })}, then run the same wl command again.`,
  })
})

it('identifies Code Mode as unavailable and labels a declaration as the person', async () => {
  const f = await fixture('opencode')
  writeFileSync(
    join(f.home, 'opencode.json'),
    JSON.stringify({ mcp: { servers: { fixture: {} } } }),
  )
  const before = await f.invoke(baseline)
  expect(before.err).toBe('')
  expect(before.out).toContain('waiting')
  expect(before.out).toContain('Ask the person')
  const declared = await f.invoke(
    [...baseline, '--metric', 'signups', '--value', '0', '--json'],
    false,
  )
  expect(declared.code, declared.err).toBe(0)
  expect(JSON.parse(declared.out).metrics[0]).toMatchObject({
    value: 0,
    channel: 'person',
    evidence: 'declared by the person',
  })
  expect((await f.invoke(['doctor', 'opencode'])).out).toContain(
    'Direct MCP calls keep their results',
  )
})
