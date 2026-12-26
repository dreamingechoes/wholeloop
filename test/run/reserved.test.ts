// A turn works without the reserved checks, and a run waits for them with a person and with a policy (#682).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { expect, it } from 'vitest'
import { reservedFolder } from '../../src/state/reserved.js'
import { bind, told } from './environment-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, APPROVE_RESULT, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'

const MARK = 'heron-4417'
const EVERY = 'Every group of spaces becomes one'
const rule = (given: string, expected: string) =>
  `console.log('${MARK}')\nrequire('node:assert').equal(require('../titles.js')('${given}'), '${expected}')\n`

async function planned(f: Fixture) {
  await f.invoke(idea)
  return only(f)
}
async function reserve(f: Fixture, given = 'a  b  c', expected = 'a b c') {
  const { id, slug } = only(f)
  const { code, result } = await f.invoke(['plan', 'reserve', slug])
  expect(code, JSON.stringify(result)).toBe(0)
  const folder = reservedFolder(f.store, id)
  writeFileSync(
    join(folder, 'reserved.md'),
    `- [ ] ${EVERY} — checked by command "node reserved/${MARK}.js"\n`,
  )
  writeFileSync(join(folder, `${MARK}.js`), rule(given, expected))
  return folder
}
const turns = (f: Fixture) => readFileSync(f.log, 'utf8')

it('approves with the reply what the person reserved, and shows no turn anything of it', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'draft')
  const { slug } = await planned(f)
  await reserve(f)
  const built = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(built, JSON.stringify(built.result)).toMatchObject({
    result: { stop: { reason: 'person', step: 'build' } },
  })
  expect(only(f)).toMatchObject({
    reserved: { count: 1 },
    lastCheck: { passed: true, reserved: { count: 1, failed: [] } },
  })
  // One that changed after they passed holds the result back, without another turn.
  const before = turns(f)
  const folder = await reserve(f, 'a   b', 'a b')
  const waits = await f.invoke(['run', slug])
  expect(waits.result.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining('are not the ones that its approval saw'),
    next: expect.stringContaining(`wl plan approve ${slug}`),
  })
  expect(turns(f)).toBe(before)
  expect((await f.invoke(['plan', 'check', slug])).code).toBe(0)
  expect((await f.invoke(['plan', 'approve', slug])).code).toBe(0)
  // The result of before does not count any more, so these run before anybody is asked.
  expect(only(f).lastCheck).toBeNull()
  expect((await f.invoke(['check', '--for', slug])).code).toBe(0)
  expect((await f.invoke(['run', slug])).result.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining('needs a person'),
  })
  const done = await f.invoke(['run', slug, '--reply', APPROVE_RESULT])
  expect(done, JSON.stringify(done.result)).toMatchObject({ code: 0 })
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain(`- [x] ${EVERY}`)
  for (const text of [turns(f), body, JSON.stringify(eventsOf(f)), JSON.stringify(done.result)]) {
    expect(text).not.toContain(MARK)
    expect(text).not.toContain(folder)
  }
})

it('is not approved by a policy while one fails', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'built', '--points', 'result', '--attempts', '2')
  const { slug } = await planned(f)
  await reserve(f, 'a  b', 'nobody can know this')
  const ended = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(ended.code).not.toBe(0)
  expect(only(f)).toMatchObject({
    commit: null,
    lastCheck: { passed: false, reserved: { failed: [EVERY] } },
  })
  const kinds = eventsOf(f).map(({ type }) => type)
  expect(kinds).toContain('check.recorded')
  expect(kinds).not.toContain('build.committed')
  expect(turns(f)).not.toContain('nobody can know this')
})

it('refuses the command in a turn, which stops there', async () => {
  const f = await fixture()
  await grant(f, 'built')
  const { slug, id } = await planned(f)
  const ended = await f.invoke(['run', slug, '--reply', APPROVE], {
    WHOLELOOP_TEST_RUN_READS: JSON.stringify([['plan', 'reserve', slug, '--last']]),
  })
  expect(ended.result.stop).toMatchObject({ reason: 'refused' })
  expect(existsSync(reservedFolder(f.store, id))).toBe(false)
})

it('keeps them out of every folder that an environment receives', async () => {
  const f = await fixture()
  await bind(f)
  await grant(f, 'built')
  const { slug } = await planned(f)
  const folder = await reserve(f)
  const ended = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(ended, JSON.stringify(ended.result)).toMatchObject({ code: 0 })
  const starts = told(f).filter(({ purpose }) => purpose === 'turn')
  expect(starts.length).toBeGreaterThan(1)
  for (const { read, write } of starts)
    for (const given of [...read, ...write])
      expect(`${folder}${sep}`.startsWith(`${given}${sep}`)).toBe(false)
  expect(only(f).lastCheck?.reserved).toMatchObject({ count: 1, failed: [] })
})
