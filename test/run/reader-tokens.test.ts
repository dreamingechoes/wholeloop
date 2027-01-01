// A client can write one response in several lines, each with the use of all of it. It counts once.
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { outputTokens } from '../../src/cost/steps.js'
import type { SessionEntry } from '../../src/install/adapter.js'
import { recoverReader } from '../../src/review/readers.js'
import { readOnlyTurn } from '../../src/run/reader.js'
import { tempDir } from '../helpers/temp.js'

/** One response in three lines and another in one: 700 tokens, and 1,900 if each line counted. */
const RESPONSES = [
  ['first', 600],
  ['first', 600],
  ['first', 600],
  ['second', 100],
] as const
const line = ([id, output]: (typeof RESPONSES)[number], timestamp: string) =>
  JSON.stringify({
    type: 'assistant',
    timestamp,
    message: {
      id,
      model: 'small',
      content: [{ type: 'text', text: 'Read.' }],
      usage: { input_tokens: 5, output_tokens: output },
    },
  })

function place() {
  const home = tempDir()
  const folder = join(home, '.claude', 'projects', 'invented')
  mkdirSync(folder, { recursive: true })
  return { home, file: join(folder, 'session-1.jsonl') }
}

it('counts each response of a reader once', async () => {
  const adapter = ADAPTERS.claude
  if (!adapter) throw new Error('Missing adapter.')
  const { home, file } = place()
  const bin = tempDir()
  writeExecutable(
    join(bin, adapter.id),
    `#!${process.execPath}
const now = new Date().toISOString()
const lines = ${JSON.stringify(RESPONSES.map((one) => line(one, 'NOW')))}
require('node:fs').writeFileSync(${JSON.stringify(file)}, lines.join('\\n').replaceAll('NOW', now) + '\\n')
console.log(JSON.stringify({ type: 'system', session_id: 'session-1' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Read.', session_id: 'session-1' }))
`,
  )
  const read = await readOnlyTurn({
    started: () => {},
    ...{ adapter, model: null, work: home, root: home, store: tempDir(), limit: 120_000 },
    prompt: 'Read the change.',
    // The client writes the day of its answer, so it needs the clock of `npm run test:later` too.
    env: { PATH: bin, HOME: home, NODE_OPTIONS: process.env.NODE_OPTIONS ?? '' },
    marks: {},
  })
  expect(read).toMatchObject({ message: 'Read.', tokens: 700 })
})

it('counts them once too when the review was interrupted', async () => {
  const { home, file } = place()
  const at = new Date().toISOString()
  appendFileSync(file, `${RESPONSES.map((one) => line(one, at)).join('\n')}\n`)
  const turn = await recoverReader(
    { root: home, store: tempDir(), id: 'run-1' },
    { HOME: home },
    { client: 'claude', model: null },
    // No process has this id, so there is nothing to stop.
    { pid: 2 ** 30, at, session: 'session-1' },
  )
  expect(turn.tokens).toBe(700)
})

it('adds responses of different subagents that share a name, and entries without one', () => {
  const at = new Date().toISOString()
  const usage = { output: 10, input: 0, cacheWrite: 0, cacheRead: 0 }
  const entry: SessionEntry = { at, role: 'agent', message: 'same', usage }
  const sub = (subagentId: string): SessionEntry => ({ ...entry, subagent: true, subagentId })
  expect(outputTokens([entry, entry, sub('a'), sub('a'), sub('b')])).toBe(30)
  expect(outputTokens([])).toBe(0)
})
