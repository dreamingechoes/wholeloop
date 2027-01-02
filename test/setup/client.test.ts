// Getting a repository ready from a client (#628): the same settings as in a terminal, and nobody works
// alone because of something that the person said before they read its limits.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { readProjectConfig } from '../../src/check/config.js'
import { run } from '../../src/cli/run.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { machine, project } from './fixture.js'

const bare = { 'package.json': '{"scripts":{"test":"node --test"}}\n' }
const session = { CLAUDE_CODE_SESSION_ID: 'fixture-main' }
const WALLED = ['work=alone', 'client=claude', 'tasks=github-issues']
/** The person said that the turns can work on this computer. */
const ALONE = [...WALLED, 'alone.walls=none']

function client() {
  const f = machine()
  writeExecutable(join(f.bin, 'ps'), LOGIN)
  const said: { timestamp: string; type: string; message: { content: string } }[] = []
  /** What the client recorded of the person, at this many seconds from now. */
  const says = (repo: string, content: string, seconds = 0) => {
    const timestamp = new Date(Date.now() + seconds * 1000).toISOString()
    said.push({ timestamp, type: 'user', message: { content } })
    const folder = f.env.CLAUDE_CONFIG_DIR ?? ''
    const file = join(folder, 'projects', repo.replace(/[^a-zA-Z0-9]/g, '-'), 'fixture-main.jsonl')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, said.map((line) => `${JSON.stringify(line)}\n`).join(''))
  }
  const apply = async (repo: string, ...args: string[]) => {
    const { code } = await f.look(repo, session)
    return f.call(repo, ['--apply', code, ...args], session)
  }
  const left = (repo: string) =>
    f.here(() => ({ settings: readProjectConfig(repo), policy: storedPolicy(f.store, repo) }))
  return { ...f, says, apply, left }
}

it('works alone only after an answer to its limits, and leaves what a terminal leaves', async () => {
  const f = client()
  const repo = project(bare)
  f.says(repo, 'Set this up, and work alone.', -5)
  const early = await f.apply(repo, ...ALONE)
  expect([early.code, early.err]).toEqual([
    3,
    expect.stringContaining('Nobody has read what this sets'),
  ])
  expect(early.err).toContain('--preview')

  const shown = await f.apply(repo, ...ALONE, '--preview')
  expect(shown.out).toContain('You let wl work alone')
  const silent = await f.apply(repo, ...ALONE)
  expect(silent.code).toBe(3)
  expect(silent.err).toContain('Nothing was written.')
  expect(silent.err).toContain('run wl setup in their own terminal')
  expect(f.left(repo)).toEqual({ settings: null, policy: null })

  f.says(repo, 'Yes, go ahead.', 1)
  const applied = await f.apply(repo, ...ALONE)
  expect(applied.code, applied.err).toBe(0)
  const { settings, policy } = f.left(repo)
  expect(policy).toMatchObject({ until: 'draft', review: { by: 'angles', minimum: 8 } })

  const other = client()
  const same = project(bare)
  const { code } = await other.look(same)
  const args = ['--apply', code, ...ALONE]
  await refusedElsewhere('setup/command 1', ['setup', ...args], other.io(same))
  expect((await other.call(same, args)).code).toBe(0)
  expect(other.left(same).settings).toEqual(settings)
})

it('does not let wl work alone without walls until the person says it', async () => {
  const f = client()
  const repo = project(bare)
  for (const more of [[], ['--preview']]) {
    const { code, err } = await f.apply(repo, ...WALLED, ...more)
    expect([code, err]).toEqual([3, expect.stringContaining('no environment is connected')])
    expect(err).toContain('alone.walls=none')
  }
  expect(f.left(repo)).toEqual({ settings: null, policy: null })
  const shown = await f.apply(repo, ...ALONE, '--preview')
  expect(shown.out).toContain('work without walls: on this computer, as you')
})

it('asks again when the limits are not the ones that were shown', async () => {
  const f = client()
  const repo = project(bare)
  await f.apply(repo, ...ALONE, '--preview')
  f.says(repo, 'Yes.', 1)
  await f.wl(repo, 'config', 'set', 'review-minimum', '5')
  const { code, err } = await f.apply(repo, ...ALONE)
  expect([code, err]).toEqual([3, expect.stringContaining('Nobody has read what this sets')])
  expect(f.left(repo).policy).toBeNull()
})

it.each([
  ['what is recommended', ['work=spec', 'client=claude', 'tasks=github-issues']],
  ['only where the tasks are', ['tasks=github-issues']],
  ['how much waits for the person', ['approvals=spec']],
  ['a command that it found', ['check=./prove-it']],
])('does not take %s from a session as the answer of the person', async (_, answers) => {
  const f = client()
  const repo = project(bare)
  f.says(repo, 'Set this up.', -5)
  expect(await f.apply(repo, ...answers)).toMatchObject({
    code: 3,
    err: expect.stringContaining('Nobody has read what this sets'),
  })
  await f.apply(repo, ...answers, '--preview')
  expect(await f.apply(repo, ...answers)).toMatchObject({
    code: 3,
    err: expect.stringContaining('Nothing was written.'),
  })
  const shared = join(repo, '.wholeloop', 'config.json')
  expect(f.left(repo)).toEqual({ settings: null, policy: null })
  expect(existsSync(shared)).toBe(false)
  f.says(repo, 'Yes.', 1)
  const { code, out } = await f.apply(repo, ...answers)
  expect([code, out]).toEqual([0, expect.stringMatching(/^(?:Set|Applied) /)])
  expect(f.left(repo).settings !== null || existsSync(shared)).toBe(true)
})

it('names the skill in a client and the command in a terminal, and starts neither', async () => {
  const f = client()
  // Without a check, a plan cannot end in a pull request.
  const repo = project({ 'notes.md': 'Notes.\n' })
  const before = f.everything(repo)
  const said = async (env: NodeJS.ProcessEnv, ...args: string[]) => {
    const io = f.io(repo, env)
    await run(args, io)
    return [...io.stdout, ...io.stderr].join('\n')
  }
  expect(await said(session, 'next')).toMatch(/not ready yet: .*checks.*\/wl-setup says how/)
  expect(await said({}, 'next')).toMatch(/not ready yet: .*checks.*wl setup says how/)
  expect(f.everything(repo)).toEqual(before)
  expect(await said(session, 'plan', 'start', 'trim-names', 'Trim names')).toContain(
    '/wl-setup says how to solve it',
  )
  expect(f.left(repo).settings).toBeNull()
  // A session needs no client on the PATH, and a terminal does.
  const ready = async (env: NodeJS.ProcessEnv) => {
    const io = f.io(project(), { ...env, PATH: '/usr/bin:/bin' })
    await run(['next'], io)
    return io.stdout.join('\n')
  }
  expect(await ready(session)).not.toContain('not ready')
  expect(await ready({})).toContain('not ready yet: client. wl setup says how')
})
