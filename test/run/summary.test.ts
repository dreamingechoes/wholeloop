// A build with nobody there writes what the reviewer reads first, and wl sends back one that is not ready.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { approved } from './refused-fixture.js'

const lines = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))

it.each([
  [
    'none',
    'is not ready: it does not begin with what was wrong or missing; "## What changes" is empty',
  ],
  ['Titles were hard to read.\n\n## What changes\n- One space.\n', '"## How to try it" is empty.'],
])('sends back a summary that is not ready, in the same turn (%#)', async (first, said) => {
  const f = await approved()
  const { result } = await f.build({ WHOLELOOP_TEST_SUMMARY_FIRST: first })
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'endpoint' })
  expect(result.turns.filter(({ step }: { step: string }) => step === 'build')).toHaveLength(1)
  const back = lines(f.log).find(({ summary }) => summary !== undefined)
  expect(back.summary).toBe(1)
  expect(back.said).toContain(`.wholeloop/work/${f.slug}/summary.md`)
  expect(back.said).toContain(said)
  expect(back.said).toContain('run the same commit again')
  const prompt = lines(f.log).find(({ step }) => step === 'build')?.prompt
  expect(prompt).toContain(
    `write ${join('.wholeloop', 'work', f.slug, 'summary.md')} for the person`,
  )
})

it.each([
  ['Blank titles are written as Untitled', 'must be a Conventional Commit subject'],
  [`fix(titles): ${'collapse spaces '.repeat(5).trim()}`, 'keep it to 72'],
])('sends back a badly written commit message, in the same turn: %s', async (first, said) => {
  const f = await approved()
  const { result } = await f.build({ WHOLELOOP_TEST_MESSAGE_FIRST: first })
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'endpoint' })
  expect(result.turns.filter(({ step }: { step: string }) => step === 'build')).toHaveLength(1)
  const back = lines(f.log).find(({ message }) => message !== undefined)
  expect(back.message).toBe(2)
  expect(back.said).toContain(said)
})
