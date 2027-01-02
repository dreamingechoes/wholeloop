// Recovery adopts what Git and the host already have only when it is exactly what passed the checks.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { crashBefore, eventsOf, file, finished, grant, rewrite } from './recovery-fixture.js'

describe('a controller killed between an effect and its record', () => {
  it('adopts a commit that matches the checked tree', async () => {
    const { f, slug } = await finished('built')
    const { branch = '', commit } = findRun(f.store, f.root, slug) ?? {}
    crashBefore(f, 'build.committed')
    expect(findRun(f.store, f.root, slug)?.commit).toBeFalsy()
    const { code, result } = await f.invoke(['run', slug])
    expect(code, JSON.stringify(result)).toBe(0)
    expect(result.turns.at(-1)).toMatchObject({ step: 'build', interrupted: true })
    expect(findRun(f.store, f.root, slug)?.commit).toBe(commit)
    expect(git(f.root, ['rev-list', '--count', `main..${branch}`])).toBe('1')
    expect(eventsOf(f)).toContainEqual(
      expect.objectContaining({
        type: 'headless.interrupted',
        done: [`Recorded the commit ${commit?.slice(0, 7)}, which matches the checked tree.`],
      }),
    )
  })

  it('settles what a power cut left half written, and touches no other change', async () => {
    const { f, slug } = await finished('built')
    const { worktree = '', branch } = findRun(f.store, f.root, slug) ?? {}
    const work = join(f.root, worktree ?? '')
    const before = readFileSync(join(work, 'titles.js'), 'utf8')
    crashBefore(f, 'build.committed')
    const crashed = readFileSync(file(f), 'utf8')
    // The system can also keep its length, without what was inside.
    writeFileSync(join(work, 'titles.js'), '\0'.repeat(before.length))
    const lock = join(f.root, '.git/refs/remotes/origin', `${branch}.lock`)
    mkdirSync(dirname(lock), { recursive: true })
    writeFileSync(lock, '')
    expect((await f.invoke(['run', slug])).code).toBe(0)
    expect(readFileSync(join(work, 'titles.js'), 'utf8')).toBe(before)
    expect(existsSync(lock)).toBe(false)
    expect(eventsOf(f)).toContainEqual(
      expect.objectContaining({
        type: 'headless.interrupted',
        done: [
          `Removed the lock that an ended Git command left on ${branch}.`,
          'Brought back a file left empty.',
          expect.stringContaining('Recorded the commit'),
        ],
      }),
    )
    writeFileSync(file(f), crashed)
    writeFileSync(join(work, 'titles.js'), 'mine\n')
    await f.invoke(['run', slug])
    expect(readFileSync(join(work, 'titles.js'), 'utf8')).toBe('mine\n')
  })

  it('adopts a commit the person had approved, and asks about one they had not', async () => {
    const { f, slug } = await finished('built', 'spec-and-result')
    crashBefore(f, 'build.committed')
    const crashed = readFileSync(file(f), 'utf8')
    expect((await f.invoke(['run', slug])).result).toMatchObject({ stop: { reason: 'endpoint' } })
    expect(eventsOf(f)).toContainEqual(
      expect.objectContaining({
        type: 'headless.interrupted',
        done: [expect.stringMatching(/matches the checked tree that the person approved\.$/)],
      }),
    )
    writeFileSync(file(f), crashed)
    rewrite(f, (events) => {
      const reply = events.map(({ type }) => type).lastIndexOf('headless.replied')
      return events.filter((_, index) => index !== reply)
    })
    expect((await f.invoke(['run', slug])).result).toMatchObject({
      stop: {
        reason: 'refused',
        message: expect.stringContaining('nothing records its approval'),
      },
    })
  })

  it('parks a commit that does not match the checked tree, and deletes nothing', async () => {
    const { f, slug } = await finished('built')
    const { branch = '', worktree = '' } = findRun(f.store, f.root, slug) ?? {}
    crashBefore(f, 'build.committed')
    const work = join(f.root, worktree ?? '')
    writeFileSync(join(work, 'titles.js'), 'module.exports = (value) => value\n')
    git(work, ['commit', '--quiet', '--no-verify', '--amend', '--no-edit', 'titles.js'])
    const head = git(f.root, ['rev-parse', branch ?? ''])
    const { code, result } = await f.invoke(['run', slug])
    expect(code).toBe(3)
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: `${branch} has the unrecorded commit ${head.slice(0, 7)}, which does not match the checked tree.`,
    })
    expect(git(f.root, ['rev-parse', branch ?? ''])).toBe(head)
    expect(existsSync(work)).toBe(true)
  })

  it('adopts an open pull request, and parks one that shows another commit', async () => {
    const { f, slug } = await finished('draft')
    const url = findRun(f.store, f.root, slug)?.pr?.url
    const head = findRun(f.store, f.root, slug)?.commit
    crashBefore(f, 'pr.opened')
    const crashed = readFileSync(file(f), 'utf8')
    const env = {
      FAKE_GH_EXISTING: JSON.stringify([{ url, number: 7, isDraft: true, body: '' }]),
    }
    const created = () =>
      readFileSync(f.gh.log, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('["pr","create"')).length
    expect(created()).toBe(1)
    const adopted = await f.invoke(['run', slug], env)
    expect(adopted, JSON.stringify(adopted.result)).toMatchObject({
      code: 0,
      result: { pullRequest: url, stop: { reason: 'endpoint' } },
    })
    expect(created()).toBe(1)

    writeFileSync(file(f), crashed)
    const offline = await f.invoke(['run', slug], { ...env, FAKE_GH_AUTH: 'fail' })
    expect(offline.result.message).toContain('could not show whether')
    expect(eventsOf(f).at(-1)?.type).not.toBe('headless.stopped')
    const view = { url, state: 'OPEN', title: 'x', body: '', headRefOid: '1'.repeat(40) }
    const parked = await f.invoke(['run', slug], { ...env, FAKE_GH_VIEW: JSON.stringify(view) })
    expect(parked.result.stop).toMatchObject({
      reason: 'refused',
      message: expect.stringContaining('does not show the checked commit'),
    })
    expect(head).toBeTruthy()
    expect(created()).toBe(1)
  })
})

it.each([
  ['a file outside the policy', 'notes.txt', 'does not allow changes to notes.txt'],
  ['a lock of an interrupted Git command', null, 'left its lock in the checkout'],
])('parks a build that left %s', async (_, path, message) => {
  const { f, slug } = await finished('built')
  await grant(f, 'built', '--paths', 'titles.js,titles.test.js')
  crashBefore(f, 'check.recorded')
  const { branch, worktree } = findRun(f.store, f.root, slug) ?? {}
  const work = join(f.root, worktree ?? '')
  // The commit belongs to the finished fixture. Before the check, only its files exist.
  git(work, ['reset', '--quiet', '--mixed', 'main'])
  expect(branch).toBeTruthy()
  const left = path
    ? join(work, path)
    : join(git(work, ['rev-parse', '--absolute-git-dir']), 'index.lock')
  writeFileSync(left, 'left behind\n')
  const { result } = await f.invoke(['run', slug])
  expect(result.stop).toMatchObject({
    reason: 'refused',
    message: expect.stringContaining(message),
  })
  expect(existsSync(left)).toBe(true)
})
