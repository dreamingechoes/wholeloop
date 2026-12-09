// The fixture keeps the relevant record shapes from a local 0.175.0 rollout. Text, paths,
// identifiers, times and counters are synthetic, with a repeated usage snapshot to pin deduping.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const reviewer = readFileSync(join('test', 'cost', 'fixtures', 'codex-reviewer.jsonl'), 'utf8')
const expected = { output: 30, input: 20, cacheWrite: 0, cacheRead: 80 }

describe('reading Codex rollouts', () => {
  it.each([
    ['# AGENTS.md instructions for the fixture\nRead the tests.', 'other'],
    ['<skill>\nInstructions for the fixture.\n</skill>', 'other'],
    ['<environment_context>\n</environment_context>', 'other'],
    ['<user_instructions>\n</user_instructions>', 'other'],
    ['$wl-plan Filter empty rows', 'person'],
    ['Please review the AGENTS.md instructions.', 'person'],
  ])('classifies a user-role message starting with %s as %s', (text, role) => {
    const line = JSON.stringify({
      timestamp: TIMESTAMP,
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
    })
    expect(parseRollout(line, ID)).toMatchObject([{ role }])
  })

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
    const reviewerFile = join(dirname(file), 'rollout-fixture-reviewer.jsonl')
    writeFileSync(reviewerFile, reviewer.replace('/work/fixture', root))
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
    const cost = async (...args: string[]) => {
      const io = memoryIo(root, env)
      expect(await run(['cost', ...args], io)).toBe(0)
      return io.stdout.join('')
    }
    const subagents = {
      threads: 1,
      tokens: { input: 4000, output: 1700, cacheWrite: 0, cacheRead: 200 },
    }
    const json = JSON.parse(await cost('filter-empty-rows', '--json'))
    expect(json.steps).toMatchObject([
      {
        source: recorded ? 'recorded' : 'found',
        sessions: [{ client: 'codex', id: ID }],
        messages: 1,
        toolCalls: 2,
        tokens: { output: 1730, input: 4020, cacheWrite: 0, cacheRead: 280 },
        subagents,
      },
    ])
    expect(json.total.subagents).toEqual(subagents)
    expect(JSON.parse(await cost('--json')).total.subagents).toEqual(subagents)
    expect(await cost('filter-empty-rows')).toContain(
      'Subagents: 1 thread, 1.7k output and 4.0k input tokens of the totals above.',
    )
    writeFileSync(file, content.split('\n')[0] ?? '')
    rmSync(reviewerFile)
    expect(codex.readSession?.(ID, context)).toBeNull()
  })
})
