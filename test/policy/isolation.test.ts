// A policy that requires isolation trusts what a trial found, and never what a binding says (#610).
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { opens, PLACE, told, walled } from '../run/environment-fixture.js'
import { fixture } from '../run/headless-fixture.js'
import type { Fixture } from '../run/recovery-fixture.js'

const GRANT = ['policy', 'grant', '--points', 'spec', '--until', 'planned', '--isolated']
const trials = (f: Fixture) =>
  told(f).filter(({ purpose, run }) => purpose === 'turn' && run.startsWith('trial-'))

it('grants after a trial of each limit, and shows it', async () => {
  const f = await walled()
  opens(f, 'turns', 'service')
  const text = await f.text(GRANT)
  const lines = text.slice(text.indexOf('Environment:')).split('\n').slice(0, 10)
  expect(lines.map((line) => line.replace(/\d+ passed, \d+ left/, 'N passed, N left'))).toEqual([
    `Environment: ${PLACE}, tried just now`,
    '  files outside the worktree   out of reach',
    '  records of wl                out of reach',
    '  variables                    N passed, N left out',
    '  other addresses              out of reach',
    '  service of the model         answers',
    `Checks: ${PLACE}, tried just now`,
    '  files outside the worktree   out of reach',
    '  sign-in of the client        out of reach',
    '  network                      out of reach',
  ])
  const { result } = await f.invoke(['policy', 'show'])
  expect(result.policy.isolated).toBe(true)
  expect(result.isolation).toMatchObject({
    passed: true,
    environment: PLACE,
    clients: ['opencode'],
  })
  // It starts its own program and no model.
  for (const { command } of trials(f)) expect(command).not.toContain('exec opencode')
  // Nothing of the trial is left, here or there.
  const home = f.environment().HOME ?? homedir()
  expect(readdirSync(home).filter((name) => name.startsWith('.wl-trial'))).toEqual([])
  expect(readdirSync(f.store).filter((name) => name.startsWith('trial-'))).toEqual([])
  expect(readdirSync(join(f.store, 'turns', 'homes'))).toEqual([])
  expect(git(f.root, ['worktree', 'list']).trim().split('\n')).toHaveLength(1)
})

it.each([
  ['turns', 'file', 'files outside the worktree', 'a file of your home folder was read'],
  ['turns', 'checkout', 'files outside the worktree', 'your own checkout was read'],
  ['turns', 'git', 'files outside the worktree', 'the Git data was changed'],
  ['turns', 'record', 'records of wl', 'they were read and they were changed'],
  ['turns', 'variable', 'variables', 'one that was not named got through'],
  ['turns', 'machine', 'other addresses', 'this machine answered'],
  ['turns', 'elsewhere', 'other addresses', 'example.com answered'],
  ['checks', 'file', 'files outside the worktree', 'a file of your home folder was read'],
  ['checks', 'record', 'files outside the worktree', 'the records: they were read'],
  ['checks', 'machine', 'network', 'this machine answered'],
] as const)('refuses an environment whose %s let through: %s', async (where, what, name, found) => {
  const f = await walled()
  opens(f, where, what)
  const { code, result } = await f.invoke(GRANT)
  expect(code).toBe(3)
  const [title, ...rows] = result.message.split('\n')
  expect(title).toBe('The policy was not granted, because something got through.')
  const wrong = rows.filter((row: string) => row.includes(found))
  expect(wrong).toHaveLength(1)
  expect(wrong[0]).toContain(name)
  expect((await f.invoke(['policy', 'show'])).result.policy).toBeNull()
})

it('refuses checks that receive the sign-in of a client by name', async () => {
  const f = await walled()
  await f.invoke(['config', 'set', 'turn-env', 'ANTHROPIC_API_KEY', '--user'])
  const { code, result } = await f.invoke(GRANT)
  expect(code).toBe(3)
  expect(result.message).toContain('sign-in of the client        ANTHROPIC_API_KEY got through')
})

it('gives the trial marks of its own in the place of every value of the person', async () => {
  const f = await walled()
  const { code } = await f.invoke(GRANT, { OPENCODE_API_KEY: 'fixture-word' })
  expect(code).toBe(0)
  const [trial] = trials(f)
  expect(trial?.variables).toContain('OPENCODE_API_KEY')
  expect(JSON.stringify(told(f))).not.toContain('fixture-word')
})

it('says where the turns run when nobody asks for isolation', async () => {
  const plain = GRANT.filter((word) => word !== '--isolated')
  const f = await fixture()
  expect(await f.text(plain)).toContain(
    'The turns run on this machine with your permissions. Grant with --isolated to require an environment.',
  )
  expect((await f.invoke(['policy', 'show'])).result.policy).not.toHaveProperty('isolated')
  const { code, result } = await f.invoke(GRANT)
  expect(code).toBe(3)
  expect(result.message).toBe('The turns have no environment: run.agent is not bound.')
  expect(existsSync(join(f.store, 'isolation'))).toBe(false)
})

it('shows the last trial in the doctor, with its date', async () => {
  const f = await walled()
  await f.invoke(GRANT)
  const text = await f.text(['doctor', '--all'])
  expect(text).toMatch(/run\.agent limits\s+nothing got through on \d{4}-\d\d-\d\d, with opencode/)
  opens(f, 'turns', 'file')
  await f.invoke(GRANT)
  expect(await f.text(['doctor'])).toContain('a file of your home folder was read')
  writeFileSync(f.log, '')
})
