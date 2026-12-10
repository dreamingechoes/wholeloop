// Clean operates on the recorded build, leaving the person's checkout and any remote refs alone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { branchExists } from '../../src/shared/git.js'
import { appendEvent } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'widen-table'
const BRANCH = `feat/${SLUG}`
const WORKTREE = `.wholeloop/worktrees/${SLUG}`
const PR = { url: 'https://example.invalid/pr/1', number: 1 }

function fixture(phase: string, extra = false) {
  const root = tempRepo()
  const store = tempDir()
  const work = join(root, WORKTREE)
  sh(root, 'git', ['worktree', 'add', '--quiet', '-b', BRANCH, WORKTREE])
  appendEvent(store, SLUG, root, { type: 'plan.started', slug: SLUG })
  appendEvent(store, SLUG, root, {
    type: 'build.started',
    branch: BRANCH,
    worktree: WORKTREE,
    base: 'main',
    limit: 3,
  })
  if (phase !== 'building') {
    writeFileSync(join(work, 'table.txt'), 'Wide table.\n')
    sh(work, 'git', ['add', 'table.txt'])
    sh(work, 'git', ['commit', '--quiet', '-m', 'widen table'])
    appendEvent(store, SLUG, root, {
      type: 'build.committed',
      commit: sh(work, 'git', ['rev-parse', 'HEAD']),
    })
  }
  if (phase === 'released') {
    appendEvent(store, SLUG, root, { type: 'pr.opened', ...PR })
    sh(root, 'git', ['merge', '--squash', BRANCH])
    sh(root, 'git', ['commit', '--quiet', '-m', 'merge table change'])
    if (extra) {
      sh(work, 'git', ['commit', '--quiet', '--allow-empty', '-m', 'follow-up kept locally'])
      appendEvent(store, SLUG, root, {
        type: 'build.committed',
        commit: sh(work, 'git', ['rev-parse', 'HEAD']),
      })
    }
    appendEvent(store, SLUG, root, {
      type: 'pr.merged',
      ...PR,
      commit: sh(root, 'git', ['rev-parse', 'HEAD']),
      mergedAt: '2026-12-01T10:00:00Z',
    })
  }
  if (phase === 'dropped')
    appendEvent(store, SLUG, root, { type: 'run.dropped', reason: 'Table is fine.' })
  const io = () => memoryIo(root, { WHOLELOOP_HOME: store })
  return { root, work, io }
}

describe('wl clean', () => {
  it.each([
    ['released', true],
    ['dropped', true],
    ['committed', false],
    ['building', false],
  ])('cleans the recorded worktree and branch when %s', async (phase, remove) => {
    const { root, work, io } = fixture(phase)
    writeFileSync(join(root, 'notes.txt'), 'My own notes.\n')
    const head = sh(root, 'git', ['rev-parse', 'HEAD'])
    const out = io()
    expect(await run(['clean', SLUG], out), out.stderr.join('\n')).toBe(remove ? 0 : 3)
    expect(existsSync(work)).toBe(!remove)
    expect(branchExists(root, BRANCH)).toBe(!remove)
    expect(sh(root, 'git', ['rev-parse', 'HEAD'])).toBe(head)
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('My own notes.\n')
    if (remove) {
      expect(out.stdout.join('\n')).toBe(
        `Removed worktree ${WORKTREE}.\nDeleted local branch ${BRANCH}.`,
      )
      const again = io()
      expect(await run(['clean', SLUG], again)).toBe(0)
      expect(again.stdout).toEqual([`Nothing to clean for ${SLUG}.`])
    }
  })

  it('refuses to discard modified and untracked files without the explicit flag', async () => {
    const { root, work, io } = fixture('dropped')
    writeFileSync(join(work, 'README.md'), 'Unfinished.\n')
    writeFileSync(join(work, 'draft.txt'), 'Notes.\n')
    const out = io()
    expect(await run(['clean', SLUG], out)).toBe(3)
    expect(out.stderr.join('\n')).toContain('README.md, draft.txt.')
    expect(out.stderr.join('\n')).toContain(`wl clean ${SLUG} --discard`)
    expect(existsSync(work)).toBe(true)
    expect(branchExists(root, BRANCH)).toBe(true)
    expect(await run(['clean', SLUG, '--discard'], io())).toBe(0)
    expect(existsSync(work)).toBe(false)
    expect(branchExists(root, BRANCH)).toBe(false)
  })

  it('keeps a local follow-up that the pull request did not merge, even if recorded', async () => {
    const { root, work, io } = fixture('released', true)
    const out = io()
    expect(await run(['clean', SLUG, '--json'], out), out.stderr.join('\n')).toBe(0)
    expect(JSON.parse(out.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/clean@1',
      removed: [{ kind: 'worktree', name: WORKTREE }],
      kept: [
        {
          kind: 'branch',
          name: BRANCH,
          commits: [expect.stringContaining('follow-up kept locally')],
        },
      ],
    })
    expect(existsSync(work)).toBe(false)
    expect(branchExists(root, BRANCH)).toBe(true)
  })

  it('keeps the person’s checked-out branch and a worktree reused by another branch', async () => {
    const { root, work, io } = fixture('dropped')
    sh(work, 'git', ['switch', '--quiet', '-c', 'feat/other'])
    sh(root, 'git', ['switch', '--quiet', BRANCH])
    const out = io()
    expect(await run(['clean', SLUG, '--discard', '--json'], out)).toBe(0)
    expect(JSON.parse(out.stdout.join(''))).toMatchObject({
      removed: [],
      kept: [
        { kind: 'worktree', name: WORKTREE },
        { kind: 'branch', name: BRANCH },
      ],
    })
    expect(sh(root, 'git', ['branch', '--show-current'])).toBe(BRANCH)
    expect(sh(work, 'git', ['branch', '--show-current'])).toBe('feat/other')
  })
})
