import { appendFileSync, chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Approvals } from '../../src/check/settings/work.js'
import { run } from '../../src/cli/run.js'
import { repeatFixture, run as sh } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, fixed, prepareApprovedBuild, SLUG } from './build-fixture.js'

describe('wl build finish and commit', () => {
  const preparePassing = async (approvals?: Approvals) => {
    const context = await prepareApprovedBuild({ approvals })
    await run(['build', 'start', SLUG], context.io())
    addSpecTest(context.repo)
    writeFileSync(join(context.repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], context.io())).toBe(0)
    return context
  }

  const passing = repeatFixture(preparePassing, ({ repo, store }) => [repo, store])

  it.each([
    ['spec', 'commit'],
    ['none', 'commit'],
    ['spec-and-result', 'approve'],
  ] as const)('reports what to do next under approvals %s', async (approvals, next) => {
    const { io } = await preparePassing(approvals)
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    const review = `For an independent review first, the person can run /wl-review ${SLUG} in a new session; it reads .wholeloop/work/${SLUG}/change.diff.`
    const commit = `wl build commit ${SLUG} --message "<subject>"`
    expect(finish.stdout.join('\n').split('\n').slice(-2)).toEqual(
      next === 'commit'
        ? [
            review,
            `Next: commit now with ${commit} --why "<paragraph>", then open the pull request with wl pr ${SLUG}.`,
          ]
        : [`Ready to commit once the person approves: ${commit}`, review],
    )
    const json = io()
    expect(await run(['build', 'finish', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/build-finish@2',
      next,
    })
  })

  it('finish reports only recorded results', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    const none = io()
    expect(await run(['build', 'finish', SLUG], none)).toBe(1)
    expect(none.stdout.join('')).toContain('No checks recorded yet.')
    const json = io()
    expect(await run(['build', 'finish', SLUG, '--json'], json)).toBe(1)
    expect(JSON.parse(json.stdout.join('')).next).toBeNull()
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const ready = io()
    expect(await run(['build', 'finish', SLUG], ready)).toBe(0)
    expect(ready.stdout.join('\n')).toMatch(/✓ test[\s\S]*titles\.js[\s\S]*Ready to commit/)
  })

  it('writes the change a commit would hold, new files included, for a review', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    writeFileSync(join(repo, 'NOTES.md'), 'Titles collapse inner spaces.\n')
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(0)
    expect(finish.stdout.join('\n')).toContain(
      `For an independent review first, the person can run /wl-review ${SLUG} in a new session; it reads .wholeloop/work/${SLUG}/change.diff.`,
    )
    const change = readFileSync(join(repo, '.wholeloop', 'work', SLUG, 'change.diff'), 'utf8')
    expect(change).toContain('+Titles collapse inner spaces.')
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    const committed = `${sh(repo, 'git', ['diff', '--stat', '--patch', '--no-renames', 'HEAD^', 'HEAD'])}\n`
    expect(change).toBe(committed)

    // After the commit, as when a review comes later under the spec approvals level (#69).
    const after = io()
    expect(await run(['build', 'finish', SLUG], after)).toBe(0)
    const sha = sh(repo, 'git', ['rev-parse', '--short=7', 'HEAD'])
    expect(after.stdout.join('\n')).toContain(
      `Committed as ${sha}. The committed change is in .wholeloop/work/${SLUG}/change.diff, for /wl-review ${SLUG} in a new session.`,
    )
    expect(readFileSync(join(repo, '.wholeloop', 'work', SLUG, 'change.diff'), 'utf8')).toBe(
      committed,
    )
  })

  it('names a file that appeared after the last check, such as a temporary fixture', async () => {
    const { repo, io } = await passing()
    mkdirSync(join(repo, 'data'))
    writeFileSync(join(repo, 'data', 'zz-sample.md'), 'temporary\n')
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(1)
    expect(finish.stdout.join('\n')).toContain(
      `New since then: data/zz-sample.md. A temporary file belongs in .wholeloop/work/${SLUG}/, which is never committed.`,
    )
    const json = io()
    await run(['build', 'finish', SLUG, '--json'], json)
    expect(JSON.parse(json.stdout.join('')).addedSinceCheck).toEqual(['data/zz-sample.md'])
    // The spec's own folder is never part of the change, so files there are never named.
    rmSync(join(repo, 'data'), { recursive: true })
    writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'sample.md'), 'fine\n')
    const clean = io()
    expect(await run(['build', 'finish', SLUG], clean)).toBe(0)
    expect(clean.stdout.join('\n')).not.toContain('New since then')
  })

  it('refuses to commit after a change made since the last check', async () => {
    const { repo, io } = await passing()
    appendFileSync(join(repo, 'titles.js'), '// tweak\n')
    const finish = io()
    expect(await run(['build', 'finish', SLUG], finish)).toBe(1)
    expect(finish.stdout.join('')).toContain('Files changed after the last check')
    const out = io()
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], out),
    ).toBe(3)
    expect(out.stderr.join('')).toContain('Files changed after the last check')
  })

  it.each([
    ['collapse spaces', 'Conventional Commit'],
    [`fix: ${'x'.repeat(70)}`, 'keep it to 72'],
    ['fix: collapse spaces.', 'period'],
  ])('refuses the message %j', async (message, reason) => {
    const { io } = await passing()
    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', message], out)).toBe(3)
    expect(out.stderr.join('')).toContain(reason)
  })

  it('refuses when the last check failed', async () => {
    const { repo, io } = await approvedBuild()
    await run(['build', 'start', SLUG], io())
    addSpecTest(repo)
    await run(['check', '--for', SLUG], io())
    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', 'fix: collapse spaces'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('did not pass')
  })

  it('commits exactly the tree that passed, with the goal and checks in the body', async () => {
    const { repo, io, state } = await passing()
    writeFileSync(join(repo, 'ignored.log'), 'not part of the change')
    const out = io()
    expect(
      await run(
        ['build', 'commit', SLUG, '--message', 'fix(titles): collapse repeated spaces'],
        out,
      ),
    ).toBe(0)
    const sha = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(out.stdout.join('')).toBe(
      `Committed ${sha.slice(0, 7)} on feat/${SLUG}. Open a pull request with wl pr ${SLUG}.`,
    )
    expect(sh(repo, 'git', ['rev-parse', 'HEAD^{tree}'])).toBe(state()?.lastCheck?.tree)
    expect(sh(repo, 'git', ['log', '-1', '--format=%B'])).toBe(
      'fix(titles): collapse repeated spaces\n\nTitles never contain repeated spaces.\n\nChecks: test passed on attempt 1 of 3. The base passed the same checks\nbefore the change.',
    )
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
    expect(sh(repo, 'git', ['rev-list', '--count', 'main..HEAD'])).toBe('1')
    expect(state()).toMatchObject({
      phase: 'committed',
      commit: sha,
      committedTree: sh(repo, 'git', ['rev-parse', 'HEAD^{tree}']),
    })
    // Starting it again opens it for a follow-up instead of refusing (#76).
    const again = io()
    expect(await run(['build', 'start', SLUG], again)).toBe(0)
    expect(again.stdout.join('\n')).toContain(`Reopened ${SLUG} on feat/${SLUG} for a follow-up`)
  })

  it('records a commit made by a call that could not record it, without committing twice', async () => {
    const { repo, store, io, state } = await passing()
    const events = join(store, 'runs', state()?.id ?? '', 'events.jsonl')
    const message = 'fix(titles): collapse repeated spaces'
    chmodSync(events, 0o444)
    try {
      expect(await run(['build', 'commit', SLUG, '--message', message], io())).toBe(3)
    } finally {
      chmodSync(events, 0o644)
    }
    const sha = sh(repo, 'git', ['rev-parse', 'HEAD'])
    expect(state()?.phase).toBe('building')

    const other = io()
    expect(await run(['build', 'commit', SLUG, '--message', 'fix: something else'], other)).toBe(3)
    expect(other.stderr.join('')).toMatch(
      new RegExp(`^Nothing to commit: the build of ${SLUG} has no changes\\.\\nNext: `),
    )

    const out = io()
    expect(await run(['build', 'commit', SLUG, '--message', message], out)).toBe(0)
    expect(out.stdout.join('')).toBe(
      `Recorded the existing commit ${sha.slice(0, 7)} on feat/${SLUG}. Open a pull request with wl pr ${SLUG}.`,
    )
    expect(sh(repo, 'git', ['rev-list', '--count', 'main..HEAD'])).toBe('1')
    expect(state()).toMatchObject({ phase: 'committed', commit: sha })
  })
})
