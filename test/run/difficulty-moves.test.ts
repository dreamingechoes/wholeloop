// After two failures the build goes to the model of the next level, once.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { crashDuring } from '../helpers/crash.js'
import { run as sh } from '../helpers/temp.js'
import { lines, names, planned, printed, started } from './difficulty-fixture.js'
import { eventsOf, grant, only } from './recovery-fixture.js'

it('goes on with the next model after two failures, in a conversation of its own', async () => {
  const { f, slug } = await planned()
  await grant(f, 'draft')
  const { code, result } = await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_FAILS: 'small' })
  expect(code, JSON.stringify(result)).toBe(0)
  expect(names(f).slice(-2)).toEqual(['build: opencode small', 'build: opencode medium'])
  const [first, second] = started(f).slice(-2)
  expect(second.argv).not.toContain('--session')
  expect(second.prompt).toContain('earlier-build.md first')
  expect(second.prompt).toContain('1 of 3 attempts are left')
  expect(first.prompt).not.toContain('earlier-build.md')
  const { earlier } = JSON.parse(lines(f).find((line) => line.startsWith('{"earlier"')) ?? '{}')
  expect(earlier).toContain('Attempt 2 failed.')
  expect(earlier).toContain('+module.exports = (value) => value.trim() // small 2')
  // The attempts are those that the run had, and the first model was stopped before a third one.
  expect(only(f).history.map(({ passed }) => passed)).toEqual([false, false, true])
  expect(result.movedUp).toMatchObject({
    from: 'easy',
    to: 'normal',
    before: { client: 'opencode', model: 'small' },
    after: { client: 'opencode', model: 'medium' },
    attempts: 2,
  })
  const line = 'Built by small, then by medium after 2 attempts.'
  expect(readFileSync(join(f.gh.bin, 'body.md'), 'utf8')).toContain(line)
  expect(await printed(f, 'run', slug)).toContain(line)
  expect(await printed(f, 'log', slug)).toContain(
    'Moved up from easy to normal after 2 failed attempts. opencode medium goes on with the build',
  )
  expect(await printed(f, 'cost', slug)).toContain(line)
  const { builds, inSessions } = (await f.invoke(['cost', '--by', 'difficulty'])).result
  expect(inSessions).toBe(0)
  expect(builds).toMatchObject([
    { level: 'easy', model: 'small', builds: 1, passedFirst: 0, movedUp: 1 },
    { level: 'easy', model: 'medium', builds: 1, passedFirst: 1, movedUp: 0 },
  ])
  expect(await printed(f, 'cost', '--by', 'difficulty')).toContain('Too little evidence')
  expect(await printed(f, 'lessons')).toContain(
    '1 of 1 easy build moved up from opencode small, too few to propose a change before 5.',
  )
})

it('moves up once, and never beyond the attempts of the run', async () => {
  const { f, slug } = await planned()
  await grant(f, 'built', '--attempts', '5')
  expect((await f.invoke(['config', 'set', 'limit', '5'])).code).toBe(0)
  sh(f.root, 'git', ['commit', '-qam', 'chore: allow five attempts'])
  const { result } = await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_FAILS: 'small,medium' })
  expect(names(f).slice(-2)).toEqual(['build: opencode small', 'build: opencode medium'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
  expect(only(f).attempts).toBe(5)
  expect(eventsOf(f).filter(({ type }) => type === 'headless.moved-up')).toHaveLength(1)
})

it('goes on with the next model when the controller died between both', async () => {
  const { f, slug } = await planned()
  const env = f.environment({ WHOLELOOP_TEST_RUN_FAILS: 'small' })
  await crashDuring('failure 2', ['run', slug], f.root, env)
  expect(only(f).headless).not.toHaveProperty('movedUp')
  const { code, result } = await f.invoke(['run', slug])
  expect(code, JSON.stringify(result)).toBe(0)
  expect(names(f).slice(2)).toEqual(['build: opencode small', 'build: opencode medium'])
  expect(result.turns.find((turn: { interrupted?: true }) => turn.interrupted)).toMatchObject({
    model: 'small',
  })
})

it('measures a lost turn of the second model as its own, and does not move again', async () => {
  const { f, slug } = await planned()
  const env = f.environment({ WHOLELOOP_TEST_RUN_FAILS: 'small' })
  await crashDuring('build', ['run', slug], f.root, env)
  const { code, result } = await f.invoke(['run', slug])
  expect(code, JSON.stringify(result)).toBe(0)
  expect(names(f).slice(2)).toEqual([
    'build: opencode small',
    'build: opencode medium',
    'build: opencode medium',
  ])
  expect(started(f).at(-1).prompt).toContain('earlier-build.md first')
  expect(result.turns.find((turn: { interrupted?: true }) => turn.interrupted)).toMatchObject({
    model: 'medium',
  })
  expect(eventsOf(f).filter(({ type }) => type === 'headless.moved-up')).toHaveLength(1)
})
