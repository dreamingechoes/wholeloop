// A run whose client stops working tries its step once more, and then stops with what it knows (#793).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { alive, eventually } from '../helpers/crash.js'
import { fixture, hungProcesses, idea } from './headless-fixture.js'

const silence = BUNDLED_ADAPTERS.claude?.headless.silence
if (!silence) throw new Error('This client has no limit of silence.')
const { minutes } = silence
// Its own limit is of minutes, and the setting has no less than one. So each case gives it a short one.
afterEach(() => {
  silence.minutes = minutes
})
const CLAUDE = ['--client', 'claude', '--model', 'fixture']
/** The same scripted client, which speaks as the one that it is called. */
async function withClaude() {
  const f = await fixture()
  const script = readFileSync('test/fixtures/run/opencode.mjs', 'utf8')
  writeExecutable(join(dirname(f.log), 'claude'), script)
  await f.invoke(['policy', 'grant', '--without-walls', '--until', 'planned', '--hours', '1'])
  return f
}

it('tries a silent turn once more, and goes on', async () => {
  const f = await withClaude()
  silence.minutes = 0.15
  const going = f.invoke([...idea, ...CLAUDE], { WHOLELOOP_TEST_RUN_HANG: 'plan' })
  // The second turn works, so a busy computer can take as long as it needs for it.
  await eventually(() => hungProcesses(f.log).length)
  silence.minutes = minutes
  const { result } = await going
  expect(result.turns.map(({ step }: { step: string }) => step)).toEqual(['plan', 'plan'])
  expect(result.stop).toMatchObject({ reason: 'person', step: 'plan' })
  expect(hungProcesses(f.log).some(alive)).toBe(false)
})

it('stops the second time, and says how long it was silent', async () => {
  const f = await withClaude()
  silence.minutes = 0.03
  const { code, result } = await f.invoke([...idea, ...CLAUDE], {
    WHOLELOOP_TEST_RUN_HANG: 'plan',
    WHOLELOOP_TEST_RUN_HANGS: 'always',
  })
  expect(code).not.toBe(0)
  expect(result.turns).toHaveLength(2)
  expect(result.stop.message).toMatch(/said nothing for \d+s and had no command at work/)
  expect(hungProcesses(f.log).some(alive)).toBe(false)
})
