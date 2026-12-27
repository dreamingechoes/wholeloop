// A build runs in its own worktree, so the person's checkout keeps its branch and its uncommitted
// changes from the start of the build to its pull request (#157).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { repositoryLines } from '../../src/release/repository.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG } from '../helpers/flow.js'
import { run as sh } from '../helpers/temp.js'

import { implement, prepareApproved, WORKTREE } from './worktree-fixture.js'

const OTHER = 'slug-titles-for-links'
const OTHER_SPEC = `---
slug: ${OTHER}
status: draft
---
# Slug titles for links

## Goal
A title can be turned into a link slug.

## Context
Links are typed by hand today.

## Acceptance criteria
- [ ] 'A b' becomes 'a-b' — checked by test "slugs titles"

## Out of scope
- Accents.

## Checks
npm test

## Open questions
`

describe('two builds at once (#159)', () => {
  it('each commit only what it checked, in the same repository and store', async () => {
    const { repo, store, io, worktree } = await prepareApproved({
      '.wholeloop/config.json': JSON.stringify({
        checks: [{ name: 'test', command: 'node --test' }],
      }),
    })
    expect(await run(['plan', 'start', OTHER, '--type', 'feat', 'Slug titles'], io())).toBe(0)
    writeFileSync(specPath(repo, OTHER), OTHER_SPEC)
    expect(await run(['plan', 'approve', OTHER], io())).toBe(0)
    const other = join(repo, `.wholeloop/worktrees/${OTHER}`)
    // Started, checked and committed side by side, as two sessions would.
    const both = (args: (slug: string) => string[]) =>
      Promise.all([run(args(SLUG), io()), run(args(OTHER), io())])
    expect(await both((slug) => ['build', 'start', slug])).toEqual([0, 0])
    implement(worktree)
    writeFileSync(
      join(other, 'slug.js'),
      "module.exports = (value) => value.trim().toLowerCase().replace(/ +/g, '-')\n",
    )
    writeFileSync(
      join(other, 'slug.test.js'),
      "require('node:test')('slugs titles', () => require('node:assert').equal(require('./slug.js')('A b'), 'a-b'))\n",
    )
    expect(await both((slug) => ['check', '--for', slug])).toEqual([0, 0])
    expect(
      await both((slug) => [
        'build',
        'commit',
        slug,
        '--message',
        slug === SLUG ? 'fix(titles): collapse repeated spaces' : 'feat(titles): slug titles',
      ]),
    ).toEqual([0, 0])
    const files = (dir: string) =>
      sh(dir, 'git', ['show', '--name-only', '--format=', 'HEAD']).split('\n').sort()
    expect(files(worktree)).toEqual(['titles.js', 'titles.test.js'])
    expect(files(other)).toEqual(['slug.js', 'slug.test.js'])
    for (const [slug, dir] of [
      [SLUG, worktree],
      [OTHER, other],
    ] as const)
      expect(findRun(store, repo, slug)).toMatchObject({
        phase: 'committed',
        commit: sh(dir, 'git', ['rev-parse', 'HEAD']),
        attempts: 1,
      })
  })
})

describe('the release of a build in a worktree', () => {
  it('offers one command for the worktree and branch', () => {
    expect(
      repositoryLines(
        {
          slug: SLUG,
          current: 'main',
          branch: `fix/${SLUG}`,
          base: 'main',
          behind: 0,
          remoteBranch: false,
          localBeyond: [],
          worktree: WORKTREE,
        },
        'abcdef1234567890',
      ),
    ).toEqual(['To clean up the local build:', `  wl clean ${SLUG}`])
  })
})
