// One person works in several repositories at once, and moves some of them (#463).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { SLUG } from '../helpers/flow.js'
import { builtChange, contents, person, usedRepository } from '../helpers/own-folder.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const real = (path: string) => sh(path, 'git', ['rev-parse', '--show-toplevel'])

it('builds the same slug in two repositories and two clones at the same time', async () => {
  const who = person()
  const first = await usedRepository(who)
  const second = await usedRepository(who)
  const clone = join(tempDir(), 'clone')
  sh(first, 'git', ['clone', '--quiet', sh(first, 'git', ['remote', 'get-url', 'origin']), clone])
  await who.wl(clone, 'config', 'add-check', 'test', 'node titles.test.js')
  await who.wl(clone, 'config', 'set', 'test-sensitivity', 'off')
  const repos = [first, second, clone]
  const before = repos.map(contents)
  const built = await Promise.all(repos.map((repo) => builtChange(who, repo)))
  expect(new Set(built.map(({ spec }) => dirname(dirname(dirname(spec))))).size).toBe(3)
  expect(new Set(built.map(({ worktree }) => worktree)).size).toBe(3)
  for (const [index, repo] of repos.entries()) {
    expect(contents(repo)).toEqual(before[index])
    expect(findRun(who.store, real(repo), SLUG)?.phase).toBe('committed')
    // The commit is on the branch of its own repository only.
    expect(sh(repo, 'git', ['log', '--format=%s', '-1', `fix/${SLUG}`])).toBe(
      'fix(titles): collapse spaces',
    )
  }
  // The settings of one are not those of another.
  await who.wl(first, 'config', 'set', 'chain', 'off')
  const chain = async (repo: string) =>
    JSON.parse(await who.wl(repo, 'config', 'show', '--json')).settings.find(
      ({ key }: { key: string }) => key === 'chain',
    ).value
  expect(await Promise.all(repos.map(chain))).toEqual(['off', 'on', 'on'])
})

describe('wl repo moved', () => {
  const used = async (workspace: 'user' | 'repository') => {
    const who = person({ WHOLELOOP_WORKSPACE: workspace })
    const repo = await usedRepository(who)
    await who.wl(repo, 'config', 'set', 'worktree-links', '.env')
    mkdirSync(join(repo, '.git', 'info'), { recursive: true })
    writeFileSync(join(repo, '.git', 'info', 'exclude'), '.env\n')
    writeFileSync(join(repo, '.env'), 'A=1\n')
    if (workspace === 'repository') {
      sh(repo, 'git', ['add', '.wholeloop/config.json'])
      sh(repo, 'git', ['commit', '--quiet', '-m', 'chore: declare the checks'])
      sh(repo, 'git', ['push', '--quiet', 'origin', 'main'])
    }
    const { worktree } = await builtChange(who, repo)
    const to = join(tempDir(), 'moved here')
    renameSync(repo, to)
    return { who, repo, to, worktree }
  }

  it.each(['user', 'repository'] as const)(
    'finds the history, settings, files and checkouts of the %s layout again',
    async (workspace) => {
      const { who, repo, to, worktree } = await used(workspace)
      const checkout = worktree.replace(repo, to)
      expect(await who.wl(to, 'repo', 'moved', repo)).toBe(
        [
          `Linked 1 recorded piece of work and the settings of ${repo} to ${to}.`,
          `Repaired the build checkout ${checkout}.`,
        ].join('\n'),
      )
      expect(findRun(who.store, to, SLUG)?.phase).toBe('committed')
      expect(sh(checkout, 'git', ['status', '--porcelain'])).toBe('')
      expect(existsSync(join(checkout, '.wholeloop', 'work', SLUG, 'spec.md'))).toBe(true)
      expect(readFileSync(join(checkout, '.env'), 'utf8')).toBe('A=1\n')
      expect(await who.wl(to, 'config', 'show')).toContain('test: node titles.test.js')
      expect(JSON.parse(await who.wl(to, 'open', SLUG, '--json')).checkout).toBe(checkout)
      // The work goes on from the new place.
      expect(await who.wl(to, 'pr', SLUG)).toContain('/pull/7')
      expect(findRun(who.store, to, SLUG)?.phase).toBe('in review')
    },
  )

  it('gives a new repository at the old path a folder and a history of its own', async () => {
    const { who, repo, to } = await used('user')
    await who.wl(to, 'repo', 'moved', repo)
    mkdirSync(repo)
    cpSync(tempRepo(), repo, { recursive: true })
    const spec = JSON.parse(await who.wl(repo, 'plan', 'start', SLUG, 'Again', '--json')).spec
    expect(existsSync(spec)).toBe(false)
    expect(dirname(dirname(spec))).not.toBe(
      dirname(JSON.parse(await who.wl(to, 'open', SLUG, '--json')).folder),
    )
    expect(findRun(who.store, repo, SLUG)?.phase).toBe('planning')
    expect(findRun(who.store, to, SLUG)?.phase).toBe('committed')
  })

  it.each([
    ['the old path still holds a repository', 'still holds a repository'],
    ['the new path has work of its own', 'already has work or settings of its own'],
    ['nothing was recorded for the old path', 'Nothing is recorded for'],
    ['the path is the same', 'is already at'],
  ])('refuses when %s', async (reason, message) => {
    const { who, repo, to } = await used('user')
    if (reason.startsWith('the old path')) cpSync(to, repo, { recursive: true })
    if (reason.startsWith('the new path')) await who.wl(to, 'plan', 'start', 'new-idea', 'New')
    const from = reason.startsWith('nothing')
      ? `${repo}-other`
      : reason.endsWith('same')
        ? to
        : repo
    const io = who.io(to)
    expect(await run(['repo', 'moved', from], io)).toBe(3)
    expect(io.stderr.join('\n')).toContain(message)
    expect(findRun(who.store, to, SLUG)).toBeNull()
    rmSync(repo, { recursive: true, force: true })
  })
})
