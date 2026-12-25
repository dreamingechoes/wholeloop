// The pull request step runs without a client, and keeps the authority and the stops it had with one.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { git } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { hangPublishing } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'
import { type Fixture, finished, grant as grantUntil } from './recovery-fixture.js'

// The default time limit is a few seconds here, which a busy machine can spend on the fixture.
const grant = (f: Fixture, until: string, ...more: string[]) =>
  grantUntil(f, until, '--hours', '0.1,0.2', ...more)

const clients = (f: Fixture) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line).step)
const hostCalls = (f: Fixture, verb: string): string[][] =>
  (existsSync(f.gh.log) ? readFileSync(f.gh.log, 'utf8') : '')
    .split('\n')
    .filter((line) => line.startsWith(`["pr","${verb}"`))
    .map((line) => JSON.parse(line))

it('opens, updates and marks ready a pull request without starting a client', async () => {
  const { f, slug } = await finished('built')
  const before = clients(f)
  expect(before).toEqual(['plan', 'plan', 'build'])
  await grant(f, 'draft')
  const drafted = await f.invoke(['run', slug])
  expect(drafted, JSON.stringify(drafted.result)).toMatchObject({ code: 0 })
  const step = drafted.result.turns.at(-1)
  expect(step).toMatchObject({ step: 'pull request', tokens: 0 })
  expect(step.recorded).toContain('pr.opened')
  expect(step).not.toHaveProperty('session')
  expect(clients(f)).toEqual(before)
  const [create = []] = hostCalls(f, 'create')
  expect(create).toContain('--draft')
  expect(create[create.indexOf('--title') + 1]).toBe('fix(titles): collapse spaces')

  const run = findRun(f.store, f.root, slug)
  const open = {
    FAKE_GH_EXISTING: JSON.stringify([
      { url: run?.pr?.url, number: run?.pr?.number, isDraft: true, body: '' },
    ]),
  }
  await grant(f, 'ready', '--points', 'ready')
  await f.invoke(['policy', 'review', slug, '--finding', 'Improve the wording.'])
  const reworked = await f.invoke(['run', slug], open)
  expect(reworked.result.stop, JSON.stringify(reworked.result)).toMatchObject({
    reason: 'person',
    step: 'pull request',
  })
  expect(reworked.result.turns.at(-1)).toMatchObject({ step: 'pull request', tokens: 0 })
  expect(reworked.result.turns.at(-1).recorded).toContain('pr.updated')
  expect(clients(f)).toEqual([...before, 'build'])

  await f.invoke(['policy', 'review', slug])
  const ready = await f.invoke(['run', slug], open)
  expect(ready, JSON.stringify(ready.result)).toMatchObject({
    code: 0,
    result: { endpoint: 'ready', stop: { reason: 'endpoint' } },
  })
  expect(ready.result.turns.at(-1).recorded).toContain('pr.ready')
  expect(clients(f)).toEqual([...before, 'build'])
  expect(hostCalls(f, 'create')).toHaveLength(1)
})

it.each<[string, string[], (f: Fixture, work: string) => NodeJS.ProcessEnv | undefined, string]>([
  [
    'a policy that does not cover the change',
    ['--paths', 'docs'],
    () => undefined,
    'The policy does not allow changes to titles.js.',
  ],
  [
    'a repository rule that restricts it',
    [],
    (f) => {
      writeFileSync(join(f.root, 'AGENTS.md'), 'Policy forbidden paths: `titles.js`\n')
      return undefined
    },
    'The policy does not allow changes to titles.js.',
  ],
  [
    'uncommitted changes',
    [],
    (_, work) => {
      writeFileSync(join(work, 'titles.js'), 'module.exports = (value) => value\n')
      return undefined
    },
    'There are uncommitted changes.',
  ],
  [
    'a repository without an origin',
    [],
    (f) => {
      git(f.root, ['remote', 'remove', 'origin'])
      return undefined
    },
    'This repository has no origin remote to push to.',
  ],
  ['a host that cannot be reached', [], () => ({ FAKE_GH_AUTH: 'fail' }), 'gh is not signed in.'],
])('stops for %s with the words of wl pr', async (_, policy, prepare, message) => {
  const { f, slug } = await finished('built')
  await grant(f, 'draft', ...policy)
  const work = join(f.root, findRun(f.store, f.root, slug)?.worktree ?? '')
  const { code, result } = await f.invoke(['run', slug], prepare(f, work))
  expect(code).toBe(3)
  expect(result.stop).toMatchObject({
    reason: 'refused',
    step: 'pull request',
    message,
    next: expect.any(String),
  })
  expect(result.turns.at(-1)).toMatchObject({ step: 'pull request', refused: true, recorded: [] })
  expect(hostCalls(f, 'create')).toEqual([])
})

it('stops a pull request step that outlives the time left', async () => {
  const { f, slug } = await finished('built')
  const env = f.environment()
  hangPublishing(env)
  const used = findRun(f.store, f.root, slug)?.headless?.turns ?? []
  const limit = used.reduce((sum, { seconds }) => sum + seconds, 0) + 1
  await grantUntil(f, 'draft', '--hours', String(limit / 3600))
  const { result } = await f.invoke(['run', slug], {
    WHOLELOOP_TEST_RUN_HANG: 'pull request',
    WHOLELOOP_TEST_RUN_WL: env.WHOLELOOP_TEST_RUN_WL,
  })
  expect(result.stop).toMatchObject({ reason: 'timeout', step: 'pull request' })
  expect(result.stop.message).toContain(`${limit}s time limit: wl pr timed out.`)
})

it('reports a command that fails without a refusal, and continues once it works', async () => {
  const { f, slug } = await finished('built')
  await grant(f, 'draft')
  const bin = tempDir()
  writeExecutable(
    join(bin, 'wl'),
    '#!/bin/sh\necho "Unexpected failure: no space left" >&2\nexit 4\n',
  )
  const { PATH } = f.environment()
  const failed = await f.invoke(['run', slug], { PATH: [bin, PATH].join(delimiter) })
  expect(failed.result.stop).toEqual({
    reason: 'refused',
    step: 'pull request',
    message: 'The pull request step failed: Unexpected failure: no space left',
    next: `Fix the cause, then continue with wl run ${slug}.`,
  })
  expect((await f.invoke(['run', slug])).result.stop).toMatchObject({ reason: 'endpoint' })
})
