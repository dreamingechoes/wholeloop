// A run that a reserved check sent back too often waits for one decision of the person (#683).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { reservedFolder } from '../../src/state/reserved.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'

const MARK = 'heron-4417'
const EVERY = 'Every group of spaces becomes one'
/** The model has its check refused, and has nothing else to try. */
const GIVES_UP = { WHOLELOOP_TEST_RUN_GIVES_UP: '1' }

/** A rule that no right change passes, because its author read the task in another way. */
async function wrong(f: Fixture, expected = 'a-b') {
  const { id, slug } = only(f)
  expect((await f.invoke(['plan', 'reserve', slug])).code).toBe(0)
  const folder = reservedFolder(f.store, id)
  writeFileSync(
    join(folder, 'reserved.md'),
    `- [ ] ${EVERY} — checked by command "node reserved/${MARK}.js"\n`,
  )
  writeFileSync(
    join(folder, `${MARK}.js`),
    `require('node:assert').equal(require('../titles.js')('a  b'), '${expected}')\n`,
  )
  return slug
}
async function stopped(...points: string[]) {
  const f = await fixture()
  await f.invoke(['config', 'set', 'reserved-rounds', '1', '--user'])
  await grant(f, 'built', ...points)
  await f.invoke(idea)
  const slug = await wrong(f)
  const ended = await f.invoke(['run', slug, '--reply', APPROVE], GIVES_UP)
  return { f, slug, ended, turns: () => readFileSync(f.log, 'utf8') }
}

it.each([
  ['a person', []],
  ['a policy', ['--points', 'result']],
])('stops once with the three ways on, with %s', async (_, points) => {
  const { f, slug, ended, turns } = await stopped(...points)
  expect(ended.result.stop).toMatchObject({
    ...{ reason: 'person', step: 'build', held: true },
    message: expect.stringContaining(`came back once for the same reserved check: ${EVERY}`),
  })
  for (const way of ['--last', 'correct the rule', '--more', '--accept'])
    expect(ended.result.stop.next).toContain(way)
  // Neither another run nor words of anybody start a turn.
  const before = turns()
  expect((await f.invoke(['run', slug])).result.stop).toMatchObject({ held: true })
  const words = await f.invoke(['run', slug, '--reply', 'Go on.'])
  expect(words.code).toBe(3)
  expect(turns()).toBe(before)
  expect(before).not.toContain(MARK)
  expect(JSON.stringify(eventsOf(f))).not.toContain(MARK)
})

it('goes on with the builder when the person says so', async () => {
  const { f, slug, turns } = await stopped()
  const before = turns()
  expect((await f.invoke(['plan', 'reserve', slug, '--more'])).code).toBe(0)
  await f.invoke(['run', slug], GIVES_UP)
  expect(turns().length).toBeGreaterThan(before.length)
  // A new conversation reads the rule too, and what to do first.
  const said = turns().slice(before.length)
  expect(said).toContain(`a rule that is not in the spec: ${EVERY}.`)
  expect(said).toContain('First add a visible test that fails for the same reason')
  expect(said).not.toContain(MARK)
  expect(only(f).reserved?.told).toMatchObject([{ times: 2 }])
})

it('goes on to the end after the person took the change', async () => {
  const { f, slug } = await stopped()
  expect((await f.invoke(['plan', 'reserve', slug, '--accept', 'The rule is wrong.'])).code).toBe(0)
  const ended = await f.invoke(['run', slug])
  expect(ended, JSON.stringify(ended.result)).toMatchObject({ code: 0 })
  expect(only(f)).toMatchObject({ lastCheck: { reserved: { accepted: 'The rule is wrong.' } } })
  expect(only(f).commit).toBeTruthy()
})

it('goes on to the end after the person corrected the rule', async () => {
  const { f, slug } = await stopped()
  await wrong(f, 'a b')
  expect((await f.invoke(['plan', 'check', slug])).code).toBe(0)
  expect((await f.invoke(['plan', 'approve', slug])).code).toBe(0)
  expect(only(f)).toMatchObject({ attempts: 0, lastCheck: null })
  const ended = await f.invoke(['run', slug])
  expect(ended, JSON.stringify(ended.result)).toMatchObject({ code: 0 })
  expect(only(f).lastCheck?.reserved).toMatchObject({ count: 1, failed: [] })
})
