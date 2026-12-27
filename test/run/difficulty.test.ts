// A build goes to the model of its task's level, unless something says otherwise.
import { writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { listRuns } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { LEVELS, names, planned, printed, set, written } from './difficulty-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, grant, only } from './recovery-fixture.js'

it('builds a task with the model of its level, and says so in the report', async () => {
  const f = await fixture()
  await set(f, LEVELS)
  await grant(f, 'built')
  // The script that a criterion runs is only in the person's folder, and the build has to find it.
  const script = '.wholeloop/work/<slug>/rules.mjs'
  const spec = {
    WHOLELOOP_TEST_RUN_SPEC: written('hard', 'the reason').replace(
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
  const fails = { WHOLELOOP_TEST_RUN_SPEC: written('hard'), WHOLELOOP_TEST_RUN_FAILS: 'medium' }
  const { slug } = (await f.invoke(idea, fails)).result
  const { result } = await f.invoke(['run', slug, '--reply', APPROVE], fails)
  expect(names(f).slice(-1)).toEqual(['build: opencode medium'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
  expect(only(f).attempts).toBe(3)
  expect(result.steps).not.toHaveProperty('levels')
})

it.each<[string, Record<string, string>, NodeJS.ProcessEnv, string]>([
  ['the setting is off', { escalate: 'off' }, {}, 'limit'],
  ['it failed once and asked', {}, { WHOLELOOP_TEST_RUN_FAILS_TIMES: '1' }, 'person'],
  ['its client fails', {}, { WHOLELOOP_TEST_RUN_MODE: 'client' }, 'client'],
  ['a command is refused', {}, { WHOLELOOP_TEST_RUN_MODE: 'permission' }, 'refused'],
])('stays with its model when %s', async (_name, settings, env, reason) => {
  const { f, slug } = await planned()
  await set(f, settings)
  const { result } = await f.invoke(['run', slug], { WHOLELOOP_TEST_RUN_FAILS: 'small', ...env })
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason })
  expect(new Set(names(f).slice(2))).toEqual(new Set(['build: opencode small']))
  expect(result).not.toHaveProperty('movedUp')
})

it('gives the command line the last word on every level', async () => {
  const { f, slug } = await planned()
  const { result } = await f.invoke(['run', slug, '--model', 'mine'], {
    WHOLELOOP_TEST_RUN_FAILS: 'mine',
  })
  expect(names(f).slice(2)).toEqual(['build: opencode mine'])
  expect(result.stop).toMatchObject({ reason: 'limit' })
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
