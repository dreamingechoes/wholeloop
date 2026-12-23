// A build goes to the model of its task's level, and to the next one after it fails twice.
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/plan/workspace.js'
import { listRuns } from '../../src/state/runs.js'
import { crashDuring } from '../helpers/crash.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'

const written = (level: string, why = '') =>
  SPEC.replace('status: draft\n', `status: draft\ndifficulty: ${level}\n`).replace(
    '## Context\n',
    `## Context\n${why ? `Why ${level}: ${why}\n` : ''}`,
  )
const set = async (f: Fixture, settings: Record<string, string>) => {
  for (const [key, value] of Object.entries(settings))
    expect((await f.invoke(['config', 'set', key, value, '--user'])).code).toBe(0)
}
const lines = (f: Fixture) => readFileSync(f.log, 'utf8').split('\n')
const started = (f: Fixture) =>
  lines(f)
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line))
const names = (f: Fixture) =>
  started(f).map(({ step, client, model }) => `${step}: ${client} ${model}`)
const printed = async (f: Fixture, ...args: string[]) => {
  const io = memoryIo(f.root, f.environment())
  await run(args, io)
  return io.stdout.join('\n')
}
const LEVELS = { 'build-model': 'medium', 'build-easy-model': 'small', 'build-hard-model': 'large' }

/** An approved easy task, with models for the three levels. The next run builds it. */
const planned = repeatFixture(
  async () => {
    const f = await fixture()
    await set(f, LEVELS)
    await grant(f, 'planned')
    const spec = { WL_TEST_RUN_SPEC: written('easy', 'one line in one file') }
    const { slug } = (await f.invoke(idea, spec)).result
    expect((await f.invoke(['run', slug, '--reply', APPROVE], spec)).code).toBe(0)
    await grant(f, 'built')
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

it('builds a task with the model of its level, and says so in the report', async () => {
  const f = await fixture()
  await set(f, LEVELS)
  await grant(f, 'built')
  // The script that a criterion runs is only in the person's folder, and the build has to find it.
  const script = '.wholeloop/work/<slug>/rules.mjs'
  const spec = {
    WL_TEST_RUN_SPEC: written('hard', 'the reason').replace(
      '## Acceptance criteria\n',
      `## Acceptance criteria\n- [ ] The rules hold — checked by command "node ${script}"\n`,
    ),
  }
  const { slug } = (await f.invoke(idea, spec)).result
  writeFileSync(join(dirname(specPath(f.root, slug)), 'rules.mjs'), 'process.exit(0)\n')
  const { code, result } = await f.invoke(['run', slug, '--reply', APPROVE], spec)
  expect(code, JSON.stringify(result)).toBe(0)
  expect(names(f).at(-1)).toBe('build: opencode large')
  expect(result.difficulty).toEqual({ level: 'hard', why: 'the reason' })
  expect(result.steps).toMatchObject({
    build: { model: 'medium' },
    levels: { easy: { model: 'small' }, hard: { model: 'large' } },
  })
  expect(result).not.toHaveProperty('movedUp')
})

it('builds as before without settings for the levels, whatever the spec says', async () => {
  const f = await fixture()
  await set(f, { 'build-model': 'medium' })
  await grant(f, 'built')
  const fails = { WL_TEST_RUN_SPEC: written('hard'), WL_TEST_RUN_FAILS: 'medium' }
  const { slug } = (await f.invoke(idea, fails)).result
  const { result } = await f.invoke(['run', slug, '--reply', APPROVE], fails)
  expect(names(f).slice(-1)).toEqual(['build: opencode medium'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
  expect(only(f).attempts).toBe(3)
  expect(result.steps).not.toHaveProperty('levels')
})

it('goes on with the next model after two failures, in a conversation of its own', async () => {
  const { f, slug } = await planned()
  await grant(f, 'draft')
  const { code, result } = await f.invoke(['run', slug], { WL_TEST_RUN_FAILS: 'small' })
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
  const { result } = await f.invoke(['run', slug], { WL_TEST_RUN_FAILS: 'small,medium' })
  expect(names(f).slice(-2)).toEqual(['build: opencode small', 'build: opencode medium'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
  expect(only(f).attempts).toBe(5)
  expect(eventsOf(f).filter(({ type }) => type === 'headless.moved-up')).toHaveLength(1)
})

it.each<[string, Record<string, string>, NodeJS.ProcessEnv, string]>([
  ['the setting is off', { escalate: 'off' }, {}, 'limit'],
  ['it failed once and asked', {}, { WL_TEST_RUN_FAILS_TIMES: '1' }, 'person'],
  ['its client fails', {}, { WL_TEST_RUN_MODE: 'client' }, 'client'],
  ['a command is refused', {}, { WL_TEST_RUN_MODE: 'permission' }, 'refused'],
])('stays with its model when %s', async (_name, settings, env, reason) => {
  const { f, slug } = await planned()
  await set(f, settings)
  const { result } = await f.invoke(['run', slug], { WL_TEST_RUN_FAILS: 'small', ...env })
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason })
  expect(new Set(names(f).slice(2))).toEqual(new Set(['build: opencode small']))
  expect(result).not.toHaveProperty('movedUp')
})

it('gives the command line the last word on every level', async () => {
  const { f, slug } = await planned()
  const { result } = await f.invoke(['run', slug, '--model', 'mine'], { WL_TEST_RUN_FAILS: 'mine' })
  expect(names(f).slice(2)).toEqual(['build: opencode mine'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
})

it('goes on with the next model when the controller died between both', async () => {
  const { f, slug } = await planned()
  const env = f.environment({ WL_TEST_RUN_FAILS: 'small' })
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
  const env = f.environment({ WL_TEST_RUN_FAILS: 'small' })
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

it('names the missing client of any level before a run starts', async () => {
  const f = await fixture()
  await set(f, { 'build-hard-client': 'claude', 'build-hard-model': 'large' })
  const own = f.environment().PATH?.split(delimiter).slice(0, 2) ?? []
  writeExecutable(join(own[0] ?? '', 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`)
  const PATH = [...own, '/usr/bin', '/bin'].join(delimiter)
  await grant(f, 'built')
  const refused = await f.invoke(idea, { PATH })
  expect(refused.result).toMatchObject({
    message: 'The build step of hard tasks needs claude, which is not on your PATH.',
    next: expect.stringContaining('wl config set build-hard-client <id>'),
  })
  expect(listRuns(f.store)).toEqual([])
  const doctor = (await f.invoke(['doctor'], { PATH })).result
  expect(doctor.findings).toContainEqual(
    expect.objectContaining({ name: 'headless build, hard tasks', ok: false }),
  )
  expect(doctor.findings).toContainEqual(
    expect.objectContaining({ name: 'headless build, easy tasks', ok: true }),
  )
  expect(await printed(f, 'config', 'show')).toContain(
    'Headless build, hard tasks: claude large (build-hard-client in your settings; build-hard-model in your settings).',
  )
  const setup = (await f.invoke(['setup'], { PATH })).result
  expect(setup.ready).toContainEqual({
    name: 'Builds',
    detail:
      'easy tasks with opencode fixture/local, normal tasks with opencode fixture/local, hard tasks with claude large',
  })
  expect(setup.blocked).toContainEqual(
    expect.objectContaining({ detail: expect.stringContaining('builds hard tasks') }),
  )
})
