// The targeted doctor reads the same native records as cost and checks only the requested client.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import type { ClientAdapter } from '../../src/install/adapter.js'
import { adapterFixture } from '../helpers/adapter-fixture.js'
import { memoryIo } from '../helpers/io.js'

async function installed(adapter: ClientAdapter, inSession = true) {
  const f = adapterFixture(adapter, inSession)
  writeFileSync(join(f.root, 'AGENTS.md'), 'Read the tests.\n')
  expect(await run(['install', adapter.id], f.io())).toBe(0)
  const { settings } = f.paths('user')
  mkdirSync(dirname(settings), { recursive: true })
  writeFileSync(settings, f.withRule)
  return f
}

describe.each([
  ['claude', '/wl-plan Trim repeated spaces', 'AGENTS.md (present), CLAUDE.md (absent)', 7, '07'],
  [
    'codex',
    '$wl-plan Trim repeated spaces',
    'AGENTS.override.md (absent), AGENTS.md (present)',
    8,
    '08',
  ],
] as const)('wl doctor %s', (id, example, guidance, entries, second) => {
  const adapter = ADAPTERS[id] as ClientAdapter

  it('pins the targeted report in text and JSON', async () => {
    const f = await installed(adapter)
    const human = f.io()
    const lastAt = `2026-12-01T10:00:${second}.000Z`
    expect(await run(['doctor', id], human)).toBe(0)
    const lines = human.stdout
      .join('\n')
      .split('\n')
      .map((line) => line.replace(/ {2,}/g, ' '))
    expect(lines).toEqual(
      expect.arrayContaining([
        `✓ ${id} project skills not installed`,
        `✓ invocation ${example}`,
        `✓ guidance ${guidance}`,
        '✓ session fixture-main (session variable)',
        `✓ session records ${entries} entries, last at ${lastAt}.`,
        'Everything is in place.',
      ]),
    )
    expect(
      lines.some((line) => line.startsWith(`✓ ${id === 'claude' ? 'codex' : 'claude'} `)),
    ).toBe(false)
    expect(lines.includes('Permissions')).toBe(id === 'codex')
    const json = f.io()
    expect(await run(['doctor', id, '--json'], json)).toBe(0)
    const payload = JSON.parse(json.stdout.join(''))
    expect(payload.schema).toBe('wholeloop/doctor@1')
    expect(payload.client).toMatchObject({
      id,
      invocation: example,
      guidance: [
        { file: id === 'claude' ? 'AGENTS.md' : 'AGENTS.override.md', present: id === 'claude' },
        { file: id === 'claude' ? 'CLAUDE.md' : 'AGENTS.md', present: id === 'codex' },
      ],
      session: { id: 'fixture-main', client: id, reason: 'session variable', ignored: [] },
      records: { state: 'readable', entries, lastAt },
      installation: [
        { name: `${id} user`, ok: true },
        { name: `${id} user rule`, ok: true },
        { name: `${id} project`, ok: true },
      ],
      permissions: adapter.installNotes ?? [],
    })
  })

  it('passes outside a session and flags an unreadable session', async () => {
    const f = await installed(adapter, false)
    const none = f.io()
    expect(await run(['doctor', id], none)).toBe(0)
    expect(none.stdout.join('\n')).toContain(
      `No ${adapter.label} session detected; the rest of the report still applies.`,
    )
    const session = adapterFixture(adapter)
    const active = Object.fromEntries(
      Object.entries(session.env).filter(([, value]) => value === session.sessionId),
    )
    const missing = memoryIo(f.root, {
      ...f.env,
      ...Object.fromEntries(Object.keys(active).map((key) => [key, 'missing-session'])),
    })
    expect(await run(['doctor', id], missing)).toBe(1)
    expect(missing.stdout.join('\n')).toMatch(/✗ session records +Cannot read this session/)
  })
})

it.each(['unknown-client', 'constructor', ''])('refuses %j as an unknown client', async (id) => {
  const f = adapterFixture(ADAPTERS.claude as ClientAdapter, false)
  const io = f.io()
  expect(await run(['doctor', id], io)).toBe(2)
  expect(io.stderr.join('\n')).toContain('Name a client: claude, codex.')
})
