// A fingerprint of the whole working tree: tracked changes plus untracked files that are not
// ignored. It is the id of the git tree that `git add -A` would produce, computed on a copy of
// the index so the real index is untouched. Committing that same tree id is how wl build commit
// guarantees it commits exactly what passed the checks.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONFIG_PATH } from '../check/config.js'
import { git, headCommit, indexFile, kept, mergeHead } from '../shared/git.js'
import { program } from '../shared/program.js'

/**
 * The id of everything that is in the checkout now. Two calls that give the same one saw the same
 * files. It leaves the index of the person as it was.
 */
export const workingTree = (root: string): string =>
  withIndex(root, readIndex(indexFile(root)), (run) => {
    run('add', '--all')
    return run('write-tree')
  })

/**
 * An index and when Git wrote it. Git reads again any file changed in the second its index was
 * written, or later. A copy with a newer date would hide an edit of the same length in that second.
 */
interface Index {
  content: Buffer
  written: Date
}

const readIndex = (path: string): Index | null =>
  existsSync(path) ? { content: readFileSync(path), written: statSync(path).mtime } : null

/** Runs Git on a private copy of an index, or on none where Git has not written any yet. */
function withIndex<T>(
  root: string,
  start: Index | null,
  use: (run: (...args: string[]) => string, index: string) => T,
): T {
  const dir = mkdtempSync(join(tmpdir(), 'wl-index-'))
  const index = join(dir, 'index')
  try {
    // Copying the real index keeps git's stat cache, so unchanged files are not hashed again.
    if (start) {
      writeFileSync(index, start.content)
      utimesSync(index, start.written, start.written)
    }
    const env = { ...process.env, GIT_INDEX_FILE: index }
    return use(
      (...args) =>
        execFileSync(program('git'), kept(...args), {
          cwd: root,
          env,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }).trim(),
      index,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A working tree as it was, to compare with later. */
interface TreeSnapshot {
  tree: () => string
  /** The working tree now, or null while it is still the same. */
  changed: () => string | null
}

/**
 * Remembers the working tree, to see later whether something changed it. Usually nothing did, and
 * the index kept in memory says so with one process, without a tree for either moment.
 */
export function treeSnapshot(root: string): TreeSnapshot {
  const before = withIndex(root, readIndex(indexFile(root)), (run, index) => {
    run('add', '--all')
    return readIndex(index)
  })
  let known: string | undefined
  const tree = () => {
    known ??= withIndex(root, before, (run) => run('write-tree'))
    return known
  }
  const changed = () => {
    // Git lists what it would stage. It can also name a file that only looks changed, so any answer
    // other than nothing is settled by comparing the trees.
    if (!withIndex(root, before, (run) => run('add', '--all', '--dry-run'))) return null
    const now = workingTree(root)
    return now === tree() ? null : now
  }
  return { tree, changed }
}

/**
 * That tree with the settings as the last commit has them. The person can choose to use settings
 * without committing them, and then the commit differs from what was checked in that file only.
 */
export function treeWithoutSettings(root: string, tree: string) {
  const dir = mkdtempSync(join(tmpdir(), 'wl-index-'))
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') }
    const run = (args: string[]) =>
      execFileSync(program('git'), kept(...args), {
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
  const parent = headCommit(root)
  const merged = mergeHead(root)
  const parents = ['-p', parent, ...(merged ? ['-p', merged] : [])]
  const commit = execFileSync(program('git'), kept('commit-tree', tree, ...parents, '-F', '-'), {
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
