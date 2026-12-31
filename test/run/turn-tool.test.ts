// One bound tool for a turn of wl: what each client says about it, what the turn starts with, and what
// it never gets.
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import type { ClientAdapter } from '../../src/install/adapter.js'
import { reachTool } from '../../src/run/turn-tool.js'
import { alive } from '../helpers/crash.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

type State = 'ready' | 'signin' | 'failed'
const SERVERS: Record<string, State> = { documents: 'ready', other: 'ready' }

function fixture(client: string, servers = SERVERS, extra: NodeJS.ProcessEnv = {}) {
  const adapter = ADAPTERS[client] as ClientAdapter
  const home = tempDir()
  const root = tempRepo({ 'README.md': '# Titles\n' })
  const bin = tempDir('wl-bin-')
  const log = join(bin, 'log.jsonl')
  writeExecutable(
    join(bin, client),
    `#!/usr/bin/env node\nimport(${JSON.stringify(resolve('test/fixtures/tool/client.mjs'))})\n`,
  )
  const env: NodeJS.ProcessEnv = {
    ...isolatedClientEnv(),
    CLAUDE_CONFIG_DIR: undefined,
    HOME: home,
    WHOLELOOP_HOME: join(home, 'store'),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    WHOLELOOP_TEST_TOOL_LOG: log,
    WHOLELOOP_TEST_SERVERS: JSON.stringify(servers),
    ...extra,
  }
  const declared = Object.fromEntries(Object.keys(servers).map((name) => [name, {}]))
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: declared }))
  const context = { home, env, root, cwd: root }
  return {
    ...{ adapter, home, root, env, context },
    starts: () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    reach: (source: string) => reachTool(adapter, source, context),
  }
}

/** What a turn is started with, as one text. */
async function started(client: string, servers = SERVERS) {
  const f = fixture(client, servers)
  const reached = await f.reach('documents.search')
  if (!('use' in reached)) throw new Error(reached.problem)
  const { args, env } = f.adapter.headless.start({
    ...{ prompt: 'Ask.', cwd: f.root, writes: [], pages: false as const, tool: reached.use },
  })
  return { ...f, args, rules: JSON.parse(env?.OPENCODE_CONFIG_CONTENT ?? '{}').permissions }
}

describe.each(Object.keys(ADAPTERS))('one tool in %s', (client) => {
  it.each<[string, Record<string, State>, string, string | null]>([
    ['works', SERVERS, 'documents.search', null],
    ['has another spelling', { Documents: 'ready' }, 'documents.search', null],
    ['is not declared', SERVERS, 'absent.search', 'has no server called absent'],
    ['asks to sign in', { documents: 'signin' }, 'documents.search', 'asks somebody to sign in'],
    ['fails', { documents: 'failed' }, 'documents.search', 'did not start or did not answer'],
  ])('tells when it %s', async (_name, servers, source, problem) => {
    const reached = await fixture(client, servers).reach(source)
    if (problem) expect(reached).toEqual({ problem: expect.stringContaining(problem) })
    else expect(reached).toHaveProperty('use.tool', 'search')
    // The words of the client can carry an address or a key.
    expect(JSON.stringify(reached)).not.toMatch(/secret|https:/)
  })

  it.each(['silent', 'gone'])(
    'gives up on a client that is %s, and leaves nothing',
    async (how) => {
      // Startup counts against the deadline. A client that exits on its own
      // needs the normal allowance to record its pid under load.
      const f = fixture(client, SERVERS, {
        WHOLELOOP_TEST_TOOL: how,
        ...(how === 'silent' ? { WHOLELOOP_TOOL_MS: '3000' } : {}),
      })
      expect(await f.reach('documents.search')).toEqual({
        problem: expect.stringContaining('did not start or did not answer'),
      })
      await expect.poll(() => f.starts().some(({ pid }) => alive(pid))).toBe(false)
    },
  )

  it('ends the client once it has answered', async () => {
    const f = fixture(client)
    await f.reach('documents.search')
    await expect.poll(() => f.starts().some(({ pid }) => alive(pid))).toBe(false)
  })

  it('is given none without a way to limit it', async () => {
    const f = fixture(client)
    const { reach: _reach, ...headless } = f.adapter.headless
    expect(await reachTool({ ...f.adapter, headless }, 'documents.search', f.context)).toEqual({
      problem: expect.stringContaining('to one tool, so it gives it none'),
    })
    const { args, env } = f.adapter.headless.start({ prompt: 'Ask.', cwd: f.root, writes: [] })
    expect(JSON.stringify([args, env])).not.toContain('documents')
  })

  it('is shown by wl doctor, and only for that client', async () => {
    const f = fixture(client)
    const call = async (...args: string[]) => {
      const io = memoryIo(f.root, f.env)
      const code = await run(args, io)
      return { code, out: io.stdout.join('\n') }
    }
    for (const [name, source] of [
      ['wiki', 'documents.search'],
      ['numbers', 'absent.query'],
    ] as const)
      expect(
        (
          await call(
            'config',
            'bind',
            `research.${name}`,
            'tool',
            source,
            '--about',
            'Notes',
            '--user',
          )
        ).code,
      ).toBe(0)
    const { out } = await call('doctor', client)
    expect(out).toMatch(/✓ tool documents\.search +a turn of wl can use/)
    expect(out).toMatch(/✗ tool absent\.query +\S.* has no server called absent/)
    const before = f.starts().length
    await call('doctor')
    expect(f.starts()).toHaveLength(before)
  })
})

it('names a tool that the server does not have, where the client lists them', async () => {
  for (const client of ['claude', 'codex'])
    expect(await fixture(client).reach('documents.find')).toEqual({
      problem: expect.stringContaining('has no tool called find'),
    })
  expect(await fixture('opencode').reach('documents.find')).toMatchObject({ unlisted: true })
})

it('gives Claude Code the file of the person and one allowed tool, without their settings', async () => {
  const { args, home, starts } = await started('claude')
  const after = (name: string) => args[args.indexOf(name) + 1]
  expect(after('--mcp-config')).toBe(join(home, '.claude.json'))
  expect(after('--setting-sources')).toBe('')
  expect(after('--allowedTools')).toBe('Bash(wl:*),mcp__documents__search')
  expect(args).toContain('--strict-mcp-config')
  // The question about the connections goes nowhere near an account, and leaves no session.
  expect(starts()[0]).toMatchObject({ api: 'http://127.0.0.1:9' })
  expect(starts()[0].args).toContain('--no-session-persistence')
})

it('finds the file that Claude Code declares a server in, and refuses a private one', async () => {
  const f = fixture('claude')
  writeFileSync(join(f.root, '.mcp.json'), '{"mcpServers":{"documents":{}}}')
  expect(await f.reach('documents.search')).toHaveProperty('use.file', join(f.root, '.mcp.json'))
  const projects = { [f.root]: { mcpServers: { documents: {} } } }
  writeFileSync(join(f.home, '.claude.json'), JSON.stringify({ projects }))
  expect(await f.reach('documents.search')).toEqual({
    problem: expect.stringContaining('cannot limit to one tool'),
  })
})

it('turns every other server of Codex off, and never starts one that it cannot turn off', async () => {
  const { args } = await started('codex')
  for (const value of [
    'mcp_servers.documents.enabled_tools=["search"]',
    'mcp_servers.documents.tools.search.approval_mode="approve"',
    'mcp_servers.other.enabled=false',
    'features.apps=false',
    'features.plugins=false',
  ])
    expect(args[args.indexOf(value) - 1]).toBe('-c')
  expect(args.indexOf('exec')).toBeGreaterThan(args.indexOf('mcp_servers.other.enabled=false'))
  const f = fixture('codex', { documents: 'ready', 'team.wiki': 'ready' })
  expect(await f.reach('documents.search')).toEqual({
    problem: expect.stringContaining('cannot limit to one tool'),
  })
})

it('allows one tool in OpenCode after denying everything', async () => {
  const { rules } = await started('opencode')
  expect(rules[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
  const about = rules.filter(({ action }: { action: string }) => /documents|other/.test(action))
  expect(about).toEqual([{ action: 'documents_search', resource: '*', effect: 'allow' }])
})
