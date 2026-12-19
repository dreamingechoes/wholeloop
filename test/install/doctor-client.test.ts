// The targeted doctor reads the same native records as cost and checks only the requested client.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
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

describe.each(Object.values(ADAPTERS))('wl doctor $id', (adapter) => {
  const { id } = adapter

  it('pins the targeted report in text and JSON', async () => {
    const f = await installed(adapter)
    const human = f.io()
    const example = adapter.invoke('wl-plan', 'Trim repeated spaces')
    const guidance = [
      ...new Set([...(adapter.guidanceOverrides ?? []), 'AGENTS.md', ...adapter.guidanceFiles]),
    ].map((file) => ({
      file,
      present: file === 'AGENTS.md',
    }))
    const entries = adapter.readSession?.(f.sessionId, f.context)
    const lastAt = entries?.at(-1)?.at
    const records = entries
      ? { state: 'readable', entries: entries.length, lastAt }
      : { state: 'unsupported' }
    expect(await run(['doctor', id], human)).toBe(0)
    const lines = human.stdout
      .join('\n')
      .split('\n')
      .map((line) => line.replace(/ {2,}/g, ' '))
    expect(lines).toEqual(
      expect.arrayContaining([
        `✓ ${id} project skills not installed`,
        `✓ invocation ${example}`,
        `✓ guidance ${guidance.map(({ file, present }) => `${file} (${present ? 'present' : 'absent'})`).join(', ')}`,
        `✓ session ${f.sessionId} (session variable)`,
        entries
          ? `✓ session records ${entries.length} entries, last at ${lastAt}.`
          : '✓ session records The client keeps no readable local record. Cost will show these steps as unknown.',
        adapter.readSession
          ? '✓ research budget 30.0k output tokens, measured from the session records.'
          : '✓ research budget Cannot be checked: the client keeps no readable local record, so research keeps to a fixed number of rounds.',
        'Everything is in place.',
      ]),
    )
    expect(
      Object.keys(ADAPTERS)
        .filter((other) => other !== id)
        .some((other) => lines.some((line) => line.startsWith(`✓ ${other} `))),
    ).toBe(false)
    expect(lines.includes('Permissions')).toBe(Boolean(adapter.installNotes?.length))
    const json = f.io()
    expect(await run(['doctor', id, '--json'], json)).toBe(0)
    const payload = JSON.parse(json.stdout.join(''))
    expect(payload.schema).toBe('wholeloop/doctor@1')
    expect(payload.client).toMatchObject({
      id,
      invocation: example,
      guidance,
      session: { id: f.sessionId, client: id, reason: 'session variable', ignored: [] },
      records,
      installation: [
        { name: `${id} user`, ok: true },
        { name: `${id} user rule`, ok: true },
        { name: `${id} project`, ok: true },
      ],
      permissions: adapter.installNotes ?? [],
    })
  })

  it('passes outside a session', async () => {
    const f = await installed(adapter, false)
    const none = f.io()
    expect(await run(['doctor', id], none)).toBe(0)
    expect(none.stdout.join('\n')).toContain(
      `No ${adapter.label} session detected; the rest of the report still applies.`,
    )
  })

  it.skipIf(!adapter.readSession)('flags a detected session with unreadable records', async () => {
    const f = await installed(adapter, false)
    const missing = memoryIo(f.root, {
      ...f.env,
      ...Object.fromEntries(
        adapter.environment.sessionVariables.map((key) => [key, 'missing-session']),
      ),
    })
    // A readable store without the session means its records are not written yet (#246).
    if (adapter.canReadStore) {
      expect(await run(['doctor', id], missing)).toBe(0)
      expect(missing.stdout.join('\n')).toMatch(
        new RegExp(
          `✓ session records +No records written for this session yet: ${adapter.label} writes them`,
        ),
      )
      for (const file of f.recordFiles) rmSync(file, { force: true })
    }
    const unreadable = memoryIo(f.root, missing.env)
    expect(await run(['doctor', id], unreadable)).toBe(1)
    expect(unreadable.stdout.join('\n')).toMatch(/✗ session records +Cannot read this session/)
  })
})

it.each(['unknown-client', 'constructor', ''])('refuses %j as an unknown client', async (id) => {
  const f = adapterFixture(DEFAULT_ADAPTER, false)
  const io = f.io()
  expect(await run(['doctor', id], io)).toBe(2)
  expect(io.stderr.join('\n')).toContain(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`)
})

it('reports stray shared skills and the sample plan prompt size', async () => {
  const adapter = ADAPTERS.opencode
  if (!adapter) throw new Error('Missing OpenCode adapter')
  const f = await installed(adapter, false)
  const folder = join(f.context.home, '.agents', 'skills', 'wl-obsolete')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'SKILL.md'), 'Old skill')
  const io = f.io()
  expect(await run(['doctor', 'opencode', '--json'], io)).toBe(1)
  expect(JSON.parse(io.stdout.join('')).findings).toEqual(
    expect.arrayContaining([
      { name: 'stray skill', ok: false, detail: expect.stringContaining(folder) },
      {
        name: 'plan turn prompt',
        ok: true,
        detail: expect.stringMatching(/\d+ bytes for a sample queued plan prompt/),
      },
    ]),
  )
})
