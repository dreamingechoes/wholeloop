// The fixture keeps the relevant record shapes from a local 0.175.0 rollout. Text, paths,
// identifiers, times and counters are synthetic, with a repeated usage snapshot to pin deduping.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { codex } from '../../adapters/codex/adapter.js'
import { parseRollout } from '../../adapters/codex/sessions.js'
import { run } from '../../src/cli/run.js'
import { measure } from '../../src/cost/steps.js'
import { appendEvent, setEventSession } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const ID = 'fixture-thread'
const TIMESTAMP = '2026-12-01T10:00:00.000Z'
const first = Date.parse(TIMESTAMP)
const content = readFileSync(join('test', 'cost', 'fixtures', 'codex.jsonl'), 'utf8')
const expected = { output: 30, input: 20, cacheWrite: 0, cacheRead: 80 }

describe('reading Codex rollouts', () => {
  it('reads the prompt, two calls and one response even with repeated counters', () => {
    const entries = parseRollout(`${content}\nunrecognised record`, ID)
    expect(entries[0]).toMatchObject({ role: 'person', skill: 'wl-plan' })
    expect(entries.filter((entry) => entry.usage)).toHaveLength(1)
    expect(measure(entries, { from: first, to: first + 10_000 })).toMatchObject({
      messages: 1,
      toolCalls: 2,
      tokens: expected,
    })
  })

  it.each([true, false])('reads cost from the rollout, session recorded: %s', async (recorded) => {
    const root = tempRepo()
    const home = tempDir()
    const store = tempDir()
    const file = join(home, 'sessions', '2026', '12', '01', `rollout-${ID}.jsonl`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content.replace('/work/fixture', root))
    const env = { CODEX_HOME: home, HOME: tempDir(), WHOLELOOP_HOME: store }
    const context = { home: env.HOME, root, env }
    expect(codex.readSession?.('missing-thread', context)).toBeNull()
    expect(codex.findSessions?.(root, new Date(first), new Date(first + 8_000), context)).toEqual([
      ID,
    ])
    setEventSession(recorded ? { client: 'codex', id: ID } : null)
    appendEvent(
      store,
      'run-one',
      root,
      { type: 'plan.started', slug: 'filter-empty-rows' },
      new Date(first + 3_000),
    )
    appendEvent(
      store,
      'run-one',
      root,
      { type: 'plan.approved', hash: 'spec' },
      new Date(first + 6_000),
    )
    setEventSession(null)
    const io = memoryIo(root, env)
    expect(await run(['cost', 'filter-empty-rows', '--json'], io)).toBe(0)
    expect(JSON.parse(io.stdout.join('')).steps).toMatchObject([
      {
        source: recorded ? 'recorded' : 'found',
        sessions: [{ client: 'codex', id: ID }],
        messages: 1,
        toolCalls: 2,
        tokens: expected,
      },
    ])
    writeFileSync(file, content.split('\n')[0] ?? '')
    expect(codex.readSession?.(ID, context)).toBeNull()
  })
})
