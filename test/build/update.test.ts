// A build whose pull request fell behind its base takes the base in through wl, and the merge is
// checked and committed like any follow-up (#247).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { committedBuild, SLUG } from '../helpers/flow.js'
import { repeatFixture, run as sh, tempDir } from '../helpers/temp.js'

const BRANCH = `fix/${SLUG}`
const OPEN = JSON.stringify([
  { url: 'https://github.com/example/fixture/pull/7', number: 7, isDraft: true },
])
const BUILT = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"

async function prepareInReview() {
  const context = await committedBuild()
  const { repo, store, io } = context
  sh(repo, 'git', ['push', '--quiet', 'origin', 'main'])
  expect(await run(['pr', SLUG], io())).toBe(0)
  return { ...context, state: () => findRun(store, repo, SLUG) }
}

const inReview = repeatFixture(prepareInReview, ({ repo, remote, store, gh }) => [
  repo,
  remote,
  store,
  gh.bin,
])

/** Another change merged into origin's main after the build branched, made in a clone. */
function mergedElsewhere(remote: string, file: string, content: string): string {
  const clone = join(tempDir('wl-clone-'), 'clone')
  sh(tempDir(), 'git', ['clone', '--quiet', '--branch', 'main', remote, clone])
  sh(clone, 'git', ['config', 'user.email', 'other@example.com'])
  sh(clone, 'git', ['config', 'user.name', 'Other'])
  writeFileSync(join(clone, file), content)
  sh(clone, 'git', ['add', '-A'])
  sh(clone, 'git', ['commit', '--quiet', '-m', `change ${file}`])
  sh(clone, 'git', ['push', '--quiet', 'origin', 'main'])
  return sh(clone, 'git', ['rev-parse', 'HEAD'])
}

const parents = (repo: string) =>
  sh(repo, 'git', ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').slice(1)

describe('wl build start --update', () => {
  it('stops on conflicts, refuses markers, then commits the resolved merge that wl pr pushes', async () => {
    const { repo, remote, io, state } = await inReview()
    const head = sh(repo, 'git', ['rev-parse', 'HEAD'])
    const base = mergedElsewhere(
      remote,
      'titles.js',
      'module.exports = (value) => value.trim().toLowerCase()\n',
    )

    const update = io()
    expect(await run(['build', 'start', SLUG, '--update'], update)).toBe(0)
    expect(update.stdout.join('\n')).toContain(
      `Merged origin/main (${base.slice(0, 7)}) into ${BRANCH}, with conflicts in:\n- titles.js\n`,
    )
    expect(update.stdout.join('\n')).toContain(`wl build commit ${SLUG} concludes the merge`)
    expect(state()).toMatchObject({
      phase: 'building',
      followUp: 1,
      updates: 1,
      attempts: 0,
      merging: { base, conflicts: ['titles.js'] },
    })

    // Markers left in a conflicting file refuse the check before it spends an attempt.
    const early = io()
    expect(await run(['check', '--for', SLUG], early)).toBe(3)
    expect(early.stderr.join('\n')).toContain('Conflict markers remain in titles.js.')
    expect(state()?.attempts).toBe(0)

    writeFileSync(
      join(repo, 'titles.js'),
      "module.exports = (value) => value.trim().toLowerCase().replace(/ +/g, ' ')\n",
    )
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(
        ['build', 'commit', SLUG, '--message', 'chore(titles): merge main into the build'],
        io(),
      ),
    ).toBe(0)
    expect(parents(repo)).toEqual([head, base])
    expect(existsSync(join(repo, '.git', 'MERGE_HEAD'))).toBe(false)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
    expect(state()).toMatchObject({ phase: 'committed', merging: null })

    const pr = io({ FAKE_GH_EXISTING: OPEN })
    expect(await run(['pr', SLUG], pr)).toBe(0)
    expect(sh(remote, 'git', ['rev-parse', BRANCH])).toBe(sh(repo, 'git', ['rev-parse', 'HEAD']))
    expect(state()?.phase).toBe('in review')
  })

  it('merges a base without conflicts, to check and commit the same way', async () => {
    const { repo, remote, io, state } = await inReview()
    const base = mergedElsewhere(remote, 'NOTES.md', 'Other work.\n')
    const update = io()
    expect(await run(['build', 'start', SLUG, '--update', '--json'], update)).toBe(0)
    expect(JSON.parse(update.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/build-update@1',
      base: { ref: 'origin/main', commit: base },
      upToDate: false,
      conflicts: [],
      reopened: true,
    })
    expect(readFileSync(join(repo, 'NOTES.md'), 'utf8')).toBe('Other work.\n')
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(
        ['build', 'commit', SLUG, '--message', 'chore(titles): merge main into the build'],
        io(),
      ),
    ).toBe(0)
    expect(parents(repo)[1]).toBe(base)
    expect(state()?.merging).toBeNull()
  })

  it('commits the merge even when the base made the same change, as sibling slices do', async () => {
    const { repo, remote, io } = await inReview()
    const tree = sh(repo, 'git', ['rev-parse', 'HEAD^{tree}'])
    const base = mergedElsewhere(remote, 'titles.js', BUILT)
    expect(await run(['build', 'start', SLUG, '--update'], io())).toBe(0)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const commit = io()
    expect(
      await run(
        ['build', 'commit', SLUG, '--message', 'chore(titles): merge main into the build'],
        commit,
      ),
    ).toBe(0)
    expect(parents(repo)[1]).toBe(base)
    expect(sh(repo, 'git', ['diff', '--stat', tree, 'HEAD'])).toBe('')
  })

  it('says when the build already contains its base, and records nothing', async () => {
    const { io, state } = await inReview()
    const before = state()
    const update = io()
    expect(await run(['build', 'start', SLUG, '--update'], update)).toBe(0)
    expect(update.stdout.join('\n')).toMatch(
      new RegExp(
        `^${BRANCH} already contains origin/main \\([0-9a-f]{7}\\)\\. Nothing to merge\\.$`,
      ),
    )
    expect(state()).toEqual(before)
  })

  it('refuses uncommitted changes and a run with no build', async () => {
    const { repo, remote, io } = await inReview()
    mergedElsewhere(remote, 'NOTES.md', 'Other work.\n')
    writeFileSync(join(repo, 'scratch.txt'), 'x')
    const dirty = io()
    expect(await run(['build', 'start', SLUG, '--update'], dirty)).toBe(3)
    expect(dirty.stderr.join('\n')).toContain(`${SLUG} has changes that are not committed.`)
    expect(existsSync(join(repo, '.git', 'MERGE_HEAD'))).toBe(false)
  })
})

describe('a pull request conflicting with its base', () => {
  it('is reported by wl status and wl next with the update command', async () => {
    const { io } = await inReview()
    const conflicting = { FAKE_GH_VIEW: JSON.stringify({ mergeable: 'CONFLICTING' }) }
    const status = io(conflicting)
    expect(await run(['status'], status)).toBe(0)
    expect(status.stdout.join('\n')).toContain(
      `https://github.com/example/fixture/pull/7 conflicts with its base: wl build start ${SLUG} --update`,
    )
    const json = io(conflicting)
    expect(await run(['status', '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).runs[0].conflicting).toBe(true)
    const next = io(conflicting)
    expect(await run(['next', '--json'], next)).toBe(0)
    expect(JSON.parse(next.stdout.join(''))).toMatchObject({
      kind: 'build',
      slug: SLUG,
      command: `wl build start ${SLUG} --update`,
    })
    const mergeable = io({ FAKE_GH_VIEW: JSON.stringify({ mergeable: 'MERGEABLE' }) })
    expect(await run(['next', '--json'], mergeable)).toBe(0)
    expect(JSON.parse(mergeable.stdout.join(''))).toMatchObject({ kind: 'release' })
  })
})
