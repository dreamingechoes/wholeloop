// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { tempDir } from '../helpers/temp.js'

import { call, decide, fixture } from './fixture.js'

it('requires the person for a decision and accepts a declared exposure only on the person channel', async () => {
  const f = await fixture('person')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'rollout-session.jsonl'),
    '{"type":"user","timestamp":"2026-12-01T00:00:00Z","message":{"content":"An earlier message."}}\n',
  )
  const refused = await f.invoke(decide('hold', 'The session inferred a hold.'), {
    CLAUDE_CONFIG_DIR: home,
    CLAUDE_CODE_SESSION_ID: 'rollout-session',
  })
  expect(refused.code).toBe(3)
  expect(refused.err).toContain('The person has not answered')
  expect((await f.invoke([...call, '--exposure', '0'])).code).toBe(0)
  expect((await f.invoke(decide('widen', 'I checked the guardrail.'))).code).toBe(0)
  expect((await f.invoke([...call, '--applied'])).code).toBe(3)
  const taken = await f.invoke([...call, '--applied', '--exposure', '25%', '--json'])
  expect(taken.code, taken.err).toBe(0)
  expect(JSON.parse(taken.out).rollout.steps[0].exposure).toEqual({
    percent: 25,
    channel: 'person',
    evidence: 'declared by the person',
  })
})

it('requests the native read-back for a client-tool flag after preparing a change', async () => {
  const f = await fixture('client-tool')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  expect((await f.invoke(decide('rollback', 'Keep the flag off.'))).code).toBe(0)
  const home = tempDir()
  const session = 'read-back'
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: session }
  const first = await f.invoke([...call, '--applied'], env)
  expect(first.code, first.err).toBe(3)
  expect(first.err).toContain('call fixture.exposure with {"flag":"checkout"}')
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  const request = readRun(f.store, id).find(({ type }) => type === 'integration.tool-requested')
  const time = Date.parse(request?.at ?? '')
  const at = (offset: number) => new Date(time + offset).toISOString()
  const dir = join(home, 'projects', 'example')
  mkdirSync(dir, { recursive: true })
  const records = [
    {
      type: 'assistant',
      timestamp: at(1),
      message: {
        content: [
          {
            type: 'tool_use',
            name: 'mcp__fixture__exposure',
            id: 'tool-call',
            input: { flag: 'checkout' },
          },
        ],
      },
    },
    {
      type: 'user',
      timestamp: at(2),
      message: {
        content: [{ type: 'tool_result', tool_use_id: 'tool-call', content: '{"percent":0}' }],
      },
    },
  ]
  writeFileSync(
    join(dir, `${session}.jsonl`),
    records.map((entry) => JSON.stringify(entry)).join('\n'),
  )
  const recorded = await f.invoke([...call, '--applied', '--json'], env)
  expect(recorded.code, recorded.out || recorded.err).toBe(0)
  expect(JSON.parse(recorded.out).rollout).toMatchObject({
    pending: null,
    steps: [
      {
        decision: 'rollback',
        exposure: {
          percent: 0,
          channel: 'client-tool',
          evidence: 'observed',
          call: { id: 'tool-call' },
        },
      },
    ],
  })
})
