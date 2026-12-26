// A single Git query can identify both roots, but paths and linked worktrees must remain exact.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { mainRoot, git as query, repoRoot, repositoryRoots } from '../../src/shared/git.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

it.each(['ordinary path ', 'path with\nnewline '])(
  'reads both roots of a %s and its worktree',
  (prefix) => {
    const root = tempDir(prefix)
    git(root, 'git', ['init', '--quiet', '--template=', '--initial-branch=main'])
    writeFileSync(join(root, 'README.md'), '# Fixture\n')
    git(root, 'git', ['add', '-A'])
    git(root, 'git', ['commit', '--quiet', '-m', 'initial'])
    const work = tempDir('wl-worktree-')
    git(root, 'git', ['worktree', 'add', '--quiet', '-b', 'change', work])
    expect(repositoryRoots(root)).toEqual({ checkout: root, main: root })
    expect(repositoryRoots(work)).toEqual({ checkout: work, main: root })
    expect(repoRoot(work)).toBe(work)
    expect(mainRoot(work)).toBe(root)
  },
)

it('has no checkout roots outside a repository or in a bare origin', () => {
  expect(repositoryRoots(tempDir())).toBeNull()
  const root = tempRepo()
  const bare = tempDir('wl-bare-')
  git(root, 'git', ['init', '--quiet', '--bare', '--initial-branch=main', bare])
  expect(repositoryRoots(bare)).toBeNull()
})

it('reads an answer of more than a megabyte, as the files of a big project need', () => {
  const root = tempRepo({ 'names.txt': 'name\n'.repeat(300_000) })
  expect(query(root, ['show', 'HEAD:names.txt'])).toHaveLength(300_000 * 5 - 1)
})
