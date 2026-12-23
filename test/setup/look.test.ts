// The page of wl setup says what is there, and reading it leaves everything as it was (#483).
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { namedIn } from '../../src/setup/ignored.js'
import { run as sh, tempDir } from '../helpers/temp.js'
import { machine, PROJECT, project } from './fixture.js'

const { 'package-lock.json': _lock, ...UNLOCKED } = PROJECT
const names = (rows: { name: string }[]) => rows.map(({ name }) => name)

it('fits a project that is ready on one short page, and changes nothing', async () => {
  const f = machine(['claude', 'codex', 'opencode'])
  const repo = project()
  writeFileSync(join(repo, '.env'), 'TOKEN=fixture\n')
  const before = f.everything(repo)
  const { code, out } = await f.call(repo, [])
  expect(code).toBe(0)
  expect(out).toMatch(/Checks +test, from package\.json/)
  expect(out).toMatch(/Worktrees +npm ci, from package-lock\.json/)
  expect(out).toMatch(/Requests +\.github\/pull_request_template\.md/)
  expect(out).toMatch(/Code host +GitHub, signed in/)
  expect(out).toMatch(/client +claude +of claude, codex and opencode, all on PATH/)
  expect(out).toMatch(/approvals +spec-and-result +you approve the spec/)
  expect(out).toMatch(/links +\.env +ignored by Git/)
  expect(out).toMatch(/recipes +npm-updates +package-lock\.json in the repository/)
  expect(out).toMatch(/In the way\n {2}Nothing\./)
  expect(out).toMatch(/Next: wl setup --apply [0-9a-f]{6}, or change a choice: /)
  expect(out.split('\n').length).toBeLessThan(25)
  expect(out).not.toMatch(/checkpoints|test-sensitivity|research-budget/)
  expect(f.everything(repo)).toEqual(before)
})

type Case = [
  string,
  () => { f: ReturnType<typeof machine>; repo: string; env?: NodeJS.ProcessEnv },
  (page: Awaited<ReturnType<ReturnType<typeof machine>['look']>>) => void,
]
const CASES: Case[] = [
  [
    'a project without checks',
    () => ({ f: machine(), repo: project({ 'README.md': '# Titles\n' }) }),
    ({ blocked }) =>
      expect(blocked).toEqual([
        expect.objectContaining({ name: 'Checks', next: 'wl config add-check test "<command>"' }),
      ]),
  ],
  [
    'a project without an origin',
    () => ({ f: machine(), repo: project(PROJECT, false) }),
    ({ blocked }) =>
      expect(blocked).toEqual([
        expect.objectContaining({ name: 'Code host', next: 'git remote add origin <address>' }),
      ]),
  ],
  [
    'a host without its sign-in',
    () => ({ f: machine(), repo: project(), env: { FAKE_GH_AUTH: 'fail' } }),
    ({ blocked }) =>
      expect(blocked).toEqual([
        { name: 'Code host', detail: 'gh is not signed in.', next: 'run gh auth login.' },
      ]),
  ],
  [
    'no client at all',
    () => ({ f: machine([]), repo: project() }),
    ({ blocked, choices }) => {
      expect(names(blocked)).toEqual(['Client'])
      expect(names(choices)).not.toContain('client')
    },
  ],
  [
    'only another client',
    () => ({ f: machine(['codex']), repo: project() }),
    ({ blocked, choices }) => {
      expect(blocked).toEqual([])
      expect(choices[0]).toMatchObject({
        value: 'codex',
        reason: 'the only one on PATH',
        set: false,
      })
    },
  ],
  [
    'a repository without a commit',
    () => {
      const repo = tempDir()
      sh(repo, 'git', ['init', '--quiet', '--initial-branch=main'])
      return { f: machine(), repo }
    },
    ({ blocked }) => expect(names(blocked)).toEqual(['Checks', 'Commit', 'Code host']),
  ],
  [
    'settings that cannot be read',
    () => ({ f: machine(), repo: project({ ...PROJECT, '.wholeloop/config.json': '{' }) }),
    ({ blocked }) => expect(names(blocked)).toContain('Checks'),
  ],
  [
    'a client that the team chose and this machine does not have',
    () => ({
      f: machine(),
      repo: project({ ...PROJECT, '.wholeloop/config.json': '{"run-client":"codex"}' }),
    }),
    ({ blocked, choices }) => {
      expect(blocked).toEqual([
        expect.objectContaining({
          detail: 'codex, chosen as run-client in the repository settings, is not on your PATH.',
        }),
      ])
      expect(names(choices)).not.toContain('client')
    },
  ],
  [
    'nothing to install and no template',
    () => {
      const { '.github/pull_request_template.md': _template, ...files } = UNLOCKED
      return { f: machine(), repo: project(files) }
    },
    ({ ready, choices }) => {
      expect(ready).toContainEqual({ name: 'Worktrees', detail: 'nothing to install' })
      expect(ready).toContainEqual({ name: 'Requests', detail: 'the built-in template' })
      expect(names(choices)).toEqual(['client', 'approvals', 'models'])
    },
  ],
  [
    'ignored files that are not settings',
    () => {
      const repo = project()
      mkdirSync(join(repo, 'node_modules', 'tool'), { recursive: true })
      for (const path of ['npm.log', 'node_modules/tool/.env'])
        writeFileSync(join(repo, path), 'fixture\n')
      return { f: machine(), repo }
    },
    ({ choices }) => expect(names(choices)).not.toContain('links'),
  ],
  [
    'a hook and a formatter without a format script',
    () => {
      const repo = project({
        ...PROJECT,
        'package.json': JSON.stringify({
          scripts: { test: 'node titles.test.js' },
          devDependencies: { prettier: '^3.0.0' },
        }),
      })
      const hook = join(repo, '.git', 'hooks', 'pre-commit')
      mkdirSync(join(repo, '.git', 'hooks'), { recursive: true })
      writeFileSync(hook, '#!/bin/sh\n')
      chmodSync(hook, 0o755)
      return { f: machine(), repo }
    },
    ({ choices }) => {
      expect(choices).toHaveLength(5)
      expect(choices.at(-1)).toMatchObject({ name: 'format', value: 'npx prettier --write .' })
    },
  ],
]
it.each(CASES)('finds %s', async (_name, prepare, expected) => {
  const { f, repo, env } = prepare()
  const found = await f.look(repo, env)
  expected(found)
  expect(found.choices.length).toBeLessThanOrEqual(6)
  expect((await f.call(repo, [], env)).code).toBe(found.blocked.length ? 1 : 0)
})

it('agrees with wl doctor and is named when a plan starts', async () => {
  const f = machine([], { FAKE_GH_AUTH: 'fail' })
  const repo = project({ 'README.md': '# Titles\n' }, true)
  const { blocked } = await f.look(repo)
  expect(names(blocked)).toEqual(['Checks', 'Code host', 'Client'])
  const doctor = f.io(repo)
  expect(await run(['doctor', '--json'], doctor)).toBe(1)
  const { findings } = JSON.parse(doctor.stdout.join(''))
  for (const { name, detail, next } of blocked)
    expect(findings).toContainEqual({
      name: name.toLowerCase(),
      ok: false,
      detail: `${detail} Next: ${next}`,
    })
  const step = findings.find(({ name }: { name: string }) => name === 'headless plan')
  expect(step).toMatchObject({
    ok: false,
    detail: expect.stringContaining('is not on your PATH, and wl setup proposes another'),
  })
  const plan = f.io(repo)
  expect(await run(['plan', 'start', 'trim-titles', 'Trim titles'], plan)).toBe(0)
  expect(plan.stderr.join('\n')).toContain(
    'In the way of this change: checks, code host and client. wl setup says how to solve it.',
  )
})

it('says nothing when a plan starts in a repository that is ready', async () => {
  const f = machine()
  const plan = f.io(project())
  expect(await run(['plan', 'start', 'trim-titles', 'Trim titles'], plan)).toBe(0)
  expect(plan.stderr.join('\n')).not.toContain('wl setup')
})

it.each([
  ["Error: ENOENT: no such file, open '/tmp/base/.env'", ['.env']],
  ['Missing .env.example', []],
  ['Cannot read config/master.key', ['config/master.key']],
  ['Cannot read master.key.', ['config/master.key']],
  ['process.env is empty', []],
])('reads %j as naming %j', (output, expected) => {
  expect(namedIn(output, ['.env', 'config/master.key'])).toEqual(expected)
})
