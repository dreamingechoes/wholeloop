// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, titleTests } from '../helpers/flow.js'
import { run as sh } from '../helpers/temp.js'

import {
  approvedWithDirectCheck as approved,
  COLLAPSE,
  FIXED,
  implement,
  WORKTREE,
} from './worktree-fixture.js'

describe('a build in its own worktree', () => {
  it('names the current directory when started again from inside its worktree', async () => {
    const { io, worktree } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    // A headless turn runs in the worktree: a path relative to the repository root sent its
    // client to read the spec in the person's checkout, outside the directory it may read.
    const inside = io({}, worktree)
    expect(await run(['build', 'start', SLUG], inside)).toBe(0)
    const out = inside.stdout.join('\n')
    expect(out).toContain(
      [
        `Resumed ${SLUG} on fix/${SLUG}.`,
        'Building in ./: edit files there; your checkout is not touched.',
      ].join('\n'),
    )
    expect(out).toContain(`Spec: .wholeloop/work/${SLUG}/spec.md`)
    expect(existsSync(join(worktree, '.wholeloop', 'work', SLUG, 'spec.md'))).toBe(true)
  })

  it('goes from start to pull request without touching the person’s checkout', async () => {
    const { repo, io, worktree, state, untouched } = await approved()
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(0)
    expect(start.stdout.join('\n')).toContain(
      [
        `Started ${SLUG} on fix/${SLUG}.`,
        `Building in ${WORKTREE}/: edit files there; your checkout is not touched.`,
      ].join('\n'),
    )
    expect(state()).toMatchObject({ phase: 'building', worktree: WORKTREE })
    expect(sh(worktree, 'git', ['branch', '--show-current'])).toBe(`fix/${SLUG}`)
    untouched()

    implement(worktree)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'finish', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(worktree, 'git', ['show', '--name-only', '--format=', 'HEAD']).split('\n')).toEqual([
      'titles.js',
      'titles.test.js',
    ])
    expect(await run(['pr', SLUG], io())).toBe(0)
    expect(state()?.phase).toBe('in review')
    untouched()
    // The person's checkout never saw the build's files.
    expect(readFileSync(join(repo, 'titles.js'), 'utf8')).not.toBe(FIXED)
  })

  it('works from inside the worktree as from the person’s checkout', async () => {
    const { io, worktree } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    implement(worktree)
    const status = io({}, worktree)
    expect(await run(['status'], status)).toBe(0)
    expect(status.stdout.join('\n')).toContain(`implementing in ${WORKTREE}, no checks run yet`)
    const next = io({}, worktree)
    expect(await run(['next'], next)).toBe(0)
    expect(next.stdout.join('\n')).toContain(`${SLUG} is being built.`)
    // Criteria name their scripts relative to the work folder, which the worktree links to.
    expect(existsSync(join(worktree, '.wholeloop', 'work', SLUG, 'spec.md'))).toBe(true)
    expect(await run(['check', '--for', SLUG], io({}, worktree))).toBe(0)
    expect(sh(worktree, 'git', ['status', '--porcelain'])).toBe(
      'M titles.js\n M titles.test.js'.trimStart(),
    )
  })

  it('carries on in its worktree when the spec is approved again before the commit (#174)', async () => {
    const { io, worktree, state, untouched } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    const inside = () => io({}, worktree)
    implement(worktree)
    expect(await run(['check', '--for', SLUG], inside())).toBe(0)
    const spec = specPath(worktree, SLUG)
    const original = readFileSync(spec, 'utf8')
    writeFileSync(spec, original.replace('collapses spaces', 'collapses runs'))
    const approval = inside()
    expect(await run(['plan', 'approve', SLUG], approval)).toBe(0)
    const note = inside()
    expect(
      await run(['build', 'note', SLUG, 'Check the title with three spaces.'], note),
      note.stderr.join('\n'),
    ).toBe(0)
    expect(approval.stdout).toEqual([
      `Approved ${SLUG} again during its build. Next: carry on with the build; wl check --for ${SLUG} checks the new criteria.`,
    ])
    expect(await run(['build', 'finish', SLUG], inside())).toBe(1)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], inside()),
    ).toBe(3)

    const failed = inside()
    expect(await run(['check', '--for', SLUG, '--json'], failed)).toBe(1)
    expect(JSON.parse(failed.stdout.join(''))).toMatchObject({
      attempt: 2,
      criteria: [{ status: 'failed' }],
    })
    writeFileSync(spec, readFileSync(spec, 'utf8').replace("'a  b'", "'a   b'"))
    const json = inside()
    expect(await run(['plan', 'approve', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/plan-approve@1',
      changed: true,
      duringBuild: true,
    })
    writeFileSync(
      join(worktree, 'titles.test.js'),
      titleTests(COLLAPSE.replace('collapses spaces', 'collapses runs').replace('a  b', 'a   b')),
    )
    expect(await run(['check', '--for', SLUG], inside())).toBe(0)
    expect(state()).toMatchObject({ phase: 'building', worktree: WORKTREE, attempts: 3, limit: 3 })
    untouched()
  })

  it('takes a follow-up in a worktree made again after it was removed', async () => {
    const { repo, io, worktree, state, untouched } = await approved()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    implement(worktree)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(await run(['pr', SLUG], io())).toBe(0)
    const first = state()?.commit
    sh(repo, 'git', ['worktree', 'remove', WORKTREE])

    const reopen = io()
    expect(await run(['build', 'start', SLUG], reopen)).toBe(0)
    expect(reopen.stdout.join('\n')).toContain(
      `Reopened ${SLUG} on fix/${SLUG} for a follow-up to ${first?.slice(0, 7)}.`,
    )
    expect(sh(worktree, 'git', ['rev-parse', 'HEAD'])).toBe(first)
    writeFileSync(
      join(worktree, 'titles.test.js'),
      titleTests(COLLAPSE, "test('collapses runs', () => assert.equal(title('a    b'), 'a b'))"),
    )
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'test(titles): cover runs'], io()),
    ).toBe(0)
    expect(sh(worktree, 'git', ['rev-parse', 'HEAD^'])).toBe(first)
    untouched()
  })

  it('leaves nothing behind when a new build is refused', async () => {
    const { repo, io, worktree } = await approved()
    sh(repo, 'git', ['switch', '--quiet', 'main'])
    writeFileSync(
      join(repo, 'titles.test.js'),
      `${titleTests()}test('fails', () => { throw new Error('base') })\n`,
    )
    sh(repo, 'git', ['commit', '--quiet', '-am', 'break the base'])
    sh(repo, 'git', ['push', '--quiet'])
    sh(repo, 'git', ['switch', '--quiet', 'person/draft'])
    const start = io()
    expect(await run(['build', 'start', SLUG], start)).toBe(3)
    expect(start.stderr.join('')).toContain('The base already fails its checks')
    expect(existsSync(worktree)).toBe(false)
    expect(sh(repo, 'git', ['branch', '--list', `fix/${SLUG}`])).toBe('')
  })
})

/** A setup that installs into an ignored folder, and a base test that needs it installed. */
