// A fingerprint of the whole working tree: tracked changes plus untracked files that are not
// ignored. It is the id of the git tree that `git add -A` would produce, computed on a copy of
// the index so the real index is untouched. Committing that same tree id is how wl build commit
// guarantees it commits exactly what passed the checks.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CONFIG_PATH } from '../check/config.js'
import { git } from '../shared/git.js'

export function workingTree(root: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'wl-index-'))
  const index = join(dir, 'index')
  try {
    // Copying the real index keeps git's stat cache, so unchanged files are not hashed again.
    const real = resolve(root, git(root, ['rev-parse', '--git-path', 'index']))
    if (existsSync(real)) copyFileSync(real, index)
    const env = { ...process.env, GIT_INDEX_FILE: index }
    const run = (args: string[]) =>
      execFileSync('git', args, {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    run(['add', '--all'])
    return run(['write-tree'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// A checked tree includes the exact settings used. The person's explicit use
// choice projects only the configuration path back to HEAD for the commit.
export function treeWithoutSettings(root: string, tree: string) {
  const dir = mkdtempSync(join(tmpdir(), 'wl-index-'))
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') }
    const run = (args: string[]) =>
      execFileSync('git', args, {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    run(['read-tree', tree])
    run(['reset', '--quiet', 'HEAD', '--', CONFIG_PATH])
    return run(['write-tree'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Commits exactly the given tree on top of HEAD and moves the branch and index to it. During a
 * merge of the base (#247) the merged commit is the second parent, and the merge is concluded.
 */
export function commitTree(root: string, tree: string, message: string): string {
  const parent = git(root, ['rev-parse', 'HEAD'])
  let merged: string | null = null
  try {
    merged = git(root, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'])
  } catch {
    // No merge in progress.
  }
  const parents = ['-p', parent, ...(merged ? ['-p', merged] : [])]
  const commit = execFileSync('git', ['commit-tree', tree, ...parents, '-F', '-'], {
    cwd: root,
    input: message,
    encoding: 'utf8',
  }).trim()
  git(root, ['update-ref', '-m', 'wl build commit', 'HEAD', commit, parent])
  if (merged) git(root, ['merge', '--quit'])
  // The working tree already matches; only the index has to catch up.
  git(root, ['reset', '--quiet'])
  return commit
}
