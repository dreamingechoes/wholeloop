// A branch that somebody wrote gets its pull request, which says what was checked and what was not (#592).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listRuns } from '../../src/state/runs.js'
import { run as sh } from '../helpers/temp.js'
import { MERGE_REQUEST, PULL } from '../outcome/fixture.js'
import { BRANCH, type Branch, branch, CHECK, NOT_BUILT, SLUG } from './branch-fixture.js'

describe('wl pr start', () => {
  it.each([
    ['github', PULL, 'pull request'],
    ['gitlab', MERGE_REQUEST, 'merge request'],
  ] as const)('checks the commit and opens a draft on %s', async (host, url, change) => {
    const f = branch({ host })
    const started = await f.ok('pr', 'start', BRANCH, '--issue', '5')
    expect(started).toContain(`Branch: ${BRANCH}, 1 commit over main, at ${f.first.slice(0, 7)}.`)
    expect(started).toContain('Checks on that commit: PASS.')
    expect(started).toContain('no acceptance criteria or approval were recorded')
    expect(f.pushed()).toBeNull()
    expect(readFileSync(f.path, 'utf8')).toMatch(/^# feat\(links\): shorten links\n/)
    // Its summary is the person's to write, so an empty one proposes nothing.
    const early = await f.wl('pr', SLUG)
    expect(early.code).toBe(3)
    expect(early.err).toContain('"## What changes" is empty')
    expect(f.pushed()).toBeNull()

    f.summary()
    expect(await f.ok('pr', SLUG)).toContain(`Opened a draft ${change}: ${url}`)
    expect(f.pushed()).toBe(f.first)
    expect(f.state(SLUG)).toMatchObject({
      ...{ phase: 'in review', issue: 5, branch: BRANCH },
      pr: { url, number: 7, head: f.first },
    })
    const body =
      host === 'github'
        ? f.sent('body.md')
        : JSON.parse(readFileSync(f.env.GLAB_RECORD ?? '', 'utf8')).description
    for (const text of [
      ...['Closes #5', NOT_BUILT, 'Every link has at most **20 characters**.'],
      ...[`They ran on \`${f.first.slice(0, 7)}\``, '| links | passed |'],
      `- ${f.first.slice(0, 7)} feat(links): shorten links`,
    ])
      expect(body).toContain(text)
    expect(body).not.toMatch(/approvals:|## acceptance criteria/i)
  })

  it.each([
    [
      'a check that fails',
      (f: Branch) => f.change('long\n'),
      BRANCH,
      1,
      'Checks on that commit: FAIL',
    ],
    [
      'a check that cannot run',
      (f: Branch) => sh(f.repo, 'git', ['config', 'x.y', 'z']),
      BRANCH,
      1,
      'could not run: no-such-tool',
      [{ name: 'links', command: 'no-such-tool' }],
    ],
    [
      'a branch without commits',
      (f: Branch) => sh(f.repo, 'git', ['branch', 'empty', 'main']),
      'empty',
      3,
      'empty has no commits over main',
    ],
    ['the default branch', () => '', 'main', 3, 'main is the default branch'],
    ['a branch that is not here', () => '', 'elsewhere', 3, 'There is no branch elsewhere here'],
  ])('proposes nothing with %s', async (_, prepare, name, code, reason, checks = [CHECK]) => {
    const f = branch({ checks })
    prepare(f)
    const refused = await f.wl('pr', 'start', name)
    expect(refused.code).toBe(code)
    expect(refused.out + refused.err).toContain(reason)
    expect(refused.out + refused.err).toContain('Next: ')
    expect(listRuns(f.store, { repo: f.repo })).toEqual([])
    expect(f.pushed()).toBeNull()
  })

  it('neither checks nor changes what is not committed, and names it', async () => {
    const f = branch()
    writeFileSync(join(f.repo, 'links.txt'), 'long\n')
    writeFileSync(join(f.repo, 'notes.txt'), 'mine\n')
    const out = await f.ok('pr', 'start', BRANCH)
    expect(out).toContain('Not committed, so not checked and not proposed: links.txt, notes.txt.')
    f.summary()
    await f.ok('pr', SLUG)
    expect(readFileSync(join(f.repo, 'links.txt'), 'utf8')).toBe('long\n')
    expect(f.pushed()).toBe(f.first)
    const json = JSON.parse(await f.ok('pr', 'start', BRANCH, '--json'))
    expect(json).toMatchObject({ passed: true, uncommitted: ['links.txt', 'notes.txt'] })
    expect(sh(f.repo, 'git', ['worktree', 'list']).split('\n')).toHaveLength(1)
  })

  it('names what is not committed in another worktree that has the branch', async () => {
    const f = branch()
    const other = join(f.temp, 'other-checkout')
    sh(f.repo, 'git', ['switch', '--quiet', 'main'])
    sh(f.repo, 'git', ['worktree', 'add', '--quiet', other, BRANCH])
    writeFileSync(join(f.repo, 'here.txt'), 'of the default branch\n')
    writeFileSync(join(other, 'there.txt'), 'mine\n')
    const json = JSON.parse(await f.ok('pr', 'start', BRANCH, '--json'))
    expect(json).toMatchObject({ commit: f.first, uncommitted: ['there.txt'] })
  })

  it('takes a name for the work, and refuses one that is taken', async () => {
    const f = branch()
    expect((await f.wl('pr', 'start', BRANCH, '--as', 'x')).code).toBe(2)
    await f.ok('pr', 'start', BRANCH, '--as', 'tidy-links')
    expect(f.state('tidy-links')?.branch).toBe(BRANCH)
    sh(f.repo, 'git', ['branch', 'other', BRANCH])
    expect((await f.wl('pr', 'start', 'other', '--as', 'tidy-links')).err).toContain(
      'already exists',
    )
  })
})
