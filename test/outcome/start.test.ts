// A change that is already in production is followed from its real merge, and nobody declares one (#591).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadRun } from '../../src/build/context.js'
import { run } from '../../src/cli/run.js'
import { outcomePath } from '../../src/outcome/document.js'
import { listRuns } from '../../src/state/runs.js'
import { SLUG as BUILT, committedBuild } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh } from '../helpers/temp.js'
import { MERGE_REQUEST, outcome, PULL, PURPOSE, project, SLUG } from './fixture.js'

const NOT_BUILT = 'Not built with wl: no criteria, checks or approval were recorded.'

describe('the change it follows', () => {
  it.each([
    ['github', '7', PULL, 'pull request 7'],
    ['github', PULL, PULL, 'pull request 7'],
    ['gitlab', '7', MERGE_REQUEST, 'merge request 7'],
    ['gitlab', MERGE_REQUEST, MERGE_REQUEST, 'merge request 7'],
  ] as const)('reads a merge from %s by %s', async (host, target, url, named) => {
    const f = project({ host })
    const out = await f.ok('learn', 'start', SLUG, '--change', target, PURPOSE)
    expect(out.split('\n').slice(0, 2)).toEqual([
      `Change: ${named}, merged ${f.at.slice(0, 10)} as ${f.commit.slice(0, 7)}.`,
      NOT_BUILT,
    ])
    expect(out).toContain(`Next: write its Success checks with the person, then run wl learn`)
    expect(f.state()).toMatchObject({
      ...{ phase: 'released', merge: { commit: f.commit, at: f.at }, pr: { url, number: 7 } },
      outside: { purpose: PURPOSE, change: { title: 'Look in every field' } },
    })
    expect(readFileSync(outcomePath(f.repo, SLUG), 'utf8')).toContain(PURPOSE)
  })

  it.each(['github', 'gitlab'] as const)(
    'finds a commit of the default branch on %s',
    async (host) => {
      const f = project({ host })
      const out = await f.ok('learn', 'start', SLUG, '--change', f.commit.slice(0, 9), PURPOSE)
      expect(out).toContain('Change: "feat(search): look in every field", merged ')
      expect(f.state()?.merge?.commit).toBe(f.commit)
      expect(f.state()?.pr).toBeNull()
    },
  )

  it.each([
    ['github', 'OPEN', 'is still open'],
    ['github', 'CLOSED', 'was closed without being merged'],
    ['gitlab', 'OPEN', 'is still open'],
    ['gitlab', 'CLOSED', 'was closed without being merged'],
  ] as const)('refuses on %s a change that is %s', async (host, state, reason) => {
    const f = project({ host })
    f.says(state)
    const refused = await f.wl('learn', 'start', SLUG, '--change', '7', PURPOSE)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(reason)
    expect(f.state()).toBeNull()
  })

  it('refuses what it cannot find, and what has not reached the default branch', async () => {
    const f = project()
    sh(f.repo, 'git', ['switch', '--quiet', '-c', 'later'])
    writeFileSync(join(f.repo, 'search.js'), 'three\n')
    sh(f.repo, 'git', ['commit', '--quiet', '-am', 'feat(search): later'])
    const later = sh(f.repo, 'git', ['rev-parse', 'HEAD'])
    for (const [target, reason] of [
      [later, 'is not in main, so it has not been merged'],
      ['deadbeef', 'There is no commit deadbeef here'],
      ['later', 'There is no commit later here'],
    ] as const) {
      const refused = await f.wl('learn', 'start', SLUG, '--change', target, PURPOSE)
      expect(refused.code).toBe(3)
      expect(refused.err).toContain(reason)
    }
    f.env.FAKE_GH_VIEW = '{}'
    expect((await f.wl('learn', 'start', SLUG, '--change', '99', PURPOSE)).code).toBe(3)
    f.env.FAKE_GH_REPO = 'https://github.com/example/another'
    f.says('MERGED')
    expect((await f.wl('learn', 'start', SLUG, '--change', PULL, PURPOSE)).err).toContain(
      'belongs to another repository',
    )
    expect(listRuns(f.store, { repo: f.repo })).toEqual([])
  })

  it('takes a declared day only for something without a commit, and labels it', async () => {
    const f = project()
    for (const [args, reason] of [
      [['--since', '2026-02-30'], 'Give the day as year, month and day'],
      [['--since', '2999-01-01'], 'That day has not come yet'],
      [['--since', '2026-11-20', '--change', '7'], 'and not both'],
      [[], '--change, or the day it began with --since'],
    ] as const) {
      const refused = await f.wl('learn', 'start', SLUG, ...args, PURPOSE)
      expect(refused.code).toBe(2)
      expect(refused.err).toContain(reason)
    }
    expect((await f.wl('learn', 'start', SLUG, '--since', '2026-11-20')).err).toContain(
      'what the change was meant to achieve',
    )
    const out = await f.ok('learn', 'start', SLUG, '--since', '2026-11-20', PURPOSE)
    const label = /2026-11-20, declared by the person/
    expect(out).toMatch(label)
    expect(await f.ok('status')).toMatch(label)
    expect(await f.ok('log', SLUG)).toMatch(label)
    f.write(outcome('- [ ] Orders appear — checked by the person'))
    expect(await f.ok('learn', SLUG, '--no-wait')).toContain('Orders appear')
    const release = await f.wl('release', SLUG)
    expect(release.code).toBe(3)
    expect(release.err).toContain('without a commit')
  })
})

describe('one work for one change', () => {
  it.each([
    [['learn', 'rollout', 'release']],
    [['rollout', 'release', 'learn']],
    [['release', 'learn', 'rollout']],
  ])('goes on in the order %s without asking twice', async (order) => {
    const f = project()
    let slug = ''
    for (const command of order) {
      // Each one is asked under another name, as a person who does not remember the first would.
      const out =
        command === 'release'
          ? await f.ok('release', '7')
          : await f.ok(command, 'start', `${command}-search`, '--change', '7', PURPOSE)
      const runs = listRuns(f.store, { repo: f.repo })
      expect(runs).toHaveLength(1)
      slug ||= runs[0]?.slug ?? ''
      expect(runs[0]?.slug).toBe(slug)
      if (command !== order[0] && command !== 'release')
        expect(out).toContain(`already followed as ${slug}`)
    }
    expect(f.state(slug)?.outside).toMatchObject({ purpose: PURPOSE, rollout: true })
    const text = readFileSync(outcomePath(f.repo, slug), 'utf8')
    expect(text.match(/^## Rollout$/gm)).toHaveLength(1)
    // Its purpose is known, so it is not asked for again.
    expect((await f.wl('learn', 'start', slug)).code).toBe(0)
  })

  it('keeps what the person wrote when it starts again', async () => {
    const f = project()
    await f.ok('learn', 'start', SLUG, '--change', '7', PURPOSE)
    f.write(outcome('- [ ] Mine — checked by the person'))
    await f.ok('rollout', 'start', SLUG)
    const text = readFileSync(outcomePath(f.repo, SLUG), 'utf8')
    expect(text).toContain('- [ ] Mine — checked by the person')
    expect(text).toContain('## Rollout')
  })

  it('refuses a name that other work has', async () => {
    const f = project()
    await f.ok('learn', 'start', SLUG, '--since', '2026-11-20', PURPOSE)
    const refused = await f.wl('learn', 'start', SLUG, '--change', '7', PURPOSE)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(`Work named ${SLUG} already exists`)
  })

  it('sends a change that was built with wl to its own work', async () => {
    const { io, repo, store } = await committedBuild()
    const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
    const view = JSON.stringify({
      ...{ number: 7, url: PULL, title: 'x', body: '', state: 'MERGED', headRefOid: head },
      ...{ mergedAt: '2026-12-01T09:30:00Z', mergeCommit: { oid: head } },
      ...{ headRefName: 'x', baseRefName: 'main', baseRefOid: head, isDraft: false },
    })
    const env = { FAKE_GH_VIEW: view, FAKE_GH_REPO: 'https://github.com/example/fixture' }
    expect(await run(['pr', BUILT], io())).toBe(0)
    const released = io(env)
    expect(await run(['release', '7'], released), released.stderr.join('\n')).toBe(0)
    expect(released.stdout.join('\n')).not.toContain(NOT_BUILT)
    const refused = io(env)
    expect(await run(['learn', 'start', SLUG, '--change', '7', PURPOSE], refused)).toBe(3)
    expect(refused.stderr.join('\n')).toContain(`Next: wl learn ${BUILT}`)
    expect(listRuns(store, { repo })).toHaveLength(1)
  })
})

describe('the door of each command', () => {
  it.each([
    [['learn', 'no-such'], 'wl learn start no-such --change'],
    [['rollout', 'no-such'], 'wl rollout start no-such --change'],
    [['release', 'no-such'], 'such as wl release 128'],
    [['build', 'start', 'no-such'], 'wl plan start no-such "<idea>"'],
    [['check', '--for', 'no-such'], 'wl plan start no-such "<idea>"'],
    [['pr', 'no-such'], 'wl plan start no-such "<idea>"'],
    [['plan', 'approve', 'no-such'], 'wl plan start no-such "<idea>"'],
    [['confirm', 'no-such', 'x', '--note', 'y'], 'wl status'],
    [['open', 'no-such'], 'wl status'],
    [['done', 'no-such'], 'wl status'],
    [['clean', 'no-such'], 'wl status'],
    [['drop', 'no-such', 'why'], 'wl status'],
    [['learn', 'no-such', '--board'], 'wl learn start no-such --change'],
    [['learn', 'no-such', '--errors'], 'wl learn start no-such --change'],
  ])('wl %s names its own way to start', async (args, door) => {
    const refused = await project().wl(...args)
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain('No ')
    expect(refused.err.split('Next: ')[1]).toContain(door)
  })

  // wl run asks for a policy before anything else, and then it reads the work as every command does.
  it('of wl run is a plan', () => {
    const f = project()
    const io = memoryIo(f.repo, f.env)
    expect(() => loadRun(io, 'no-such', 'wl run <slug>')).toThrow(
      expect.objectContaining({ next: 'wl plan start no-such "<idea>"' }),
    )
  })

  it.each([
    [['build', 'start', SLUG]],
    [['pr', SLUG]],
    [['check', '--for', SLUG]],
    [['plan', 'approve', SLUG]],
    [['plan', 'check', SLUG]],
    [['learn', SLUG, '--rehearse']],
  ])('wl %s says that nothing was planned or built here', async (args) => {
    const f = project()
    await f.ok('learn', 'start', SLUG, '--change', '7', PURPOSE)
    const refused = await f.wl(...args)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('a change that wl did not build')
  })
})
