// The quick comparison may only say that nothing changed when the two trees are the same.
import { chmodSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { treeSnapshot, workingTree } from '../../src/build/tree.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

const repo = () =>
  tempRepo({ '.gitignore': 'ignored.log\n', 'titles.js': 'one\n', 'src/list.js': 'two\n' })

it.each<[string, (root: string) => void]>([
  ['an edited file', (root) => writeFileSync(join(root, 'titles.js'), 'six\n')],
  ['a new file', (root) => writeFileSync(join(root, 'new.js'), '')],
  [
    'a new file in a new folder',
    (root) => {
      mkdirSync(join(root, 'deep', 'er'), { recursive: true })
      writeFileSync(join(root, 'deep', 'er', 'new.js'), 'new\n')
    },
  ],
  ['a removed file', (root) => rmSync(join(root, 'src', 'list.js'))],
  ['a file made executable', (root) => chmodSync(join(root, 'titles.js'), 0o755)],
])('sees %s', (_name, change) => {
  const root = repo()
  const before = workingTree(root)
  const snapshot = treeSnapshot(root)
  change(root)
  const now = workingTree(root)
  expect(now).not.toBe(before)
  expect(snapshot.changed()).toBe(now)
  // Asked for only now, it is still the tree of the moment the snapshot was taken.
  expect(snapshot.tree()).toBe(before)
})

it.each<[string, (root: string) => void]>([
  ['nothing at all', () => {}],
  ['a file that Git ignores', (root) => writeFileSync(join(root, 'ignored.log'), 'noise\n')],
  [
    'a file written again with the same content',
    (root) => {
      const file = join(root, 'titles.js')
      writeFileSync(file, readFileSync(file))
      utimesSync(file, new Date(0), new Date(0))
    },
  ],
  ['a file that was only staged', (root) => run(root, 'git', ['add', '--all'])],
])('stays the same after %s', (_name, change) => {
  const root = repo()
  // What was already there when the snapshot was taken is not a change.
  writeFileSync(join(root, 'pending.js'), 'pending\n')
  const snapshot = treeSnapshot(root)
  change(root)
  expect(snapshot.changed()).toBeNull()
  expect(snapshot.tree()).toBe(workingTree(root))
})

it('works before the first commit, and leaves the real index alone', () => {
  const root = tempDir()
  run(root, 'git', ['init', '--quiet'])
  const snapshot = treeSnapshot(root)
  expect(snapshot.changed()).toBeNull()
  writeFileSync(join(root, 'first.js'), 'first\n')
  expect(snapshot.changed()).toBe(workingTree(root))
  expect(run(root, 'git', ['status', '--porcelain'])).toBe('?? first.js')
})

it('sees an edit of the same length made within the second of the last one', async () => {
  const root = repo()
  const file = join(root, 'titles.js')
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  // Git compares times in whole seconds, so both edits have to fall in the same one.
  await pause(1005 - (Date.now() % 1000))
  writeFileSync(file, 'six\n')
  const snapshot = treeSnapshot(root)
  writeFileSync(file, 'ten\n')
  await pause(1100)
  expect(snapshot.changed()).toBe(workingTree(root))
  expect(snapshot.changed()).not.toBeNull()
})
