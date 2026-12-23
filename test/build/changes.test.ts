// One Git call answers what a change adds, so its three formats must stay apart.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { treeChanges } from '../../src/build/changes.js'
import { run, tempRepo } from '../helpers/temp.js'

it('reads the status, the counts and the summary of every file as Git gives them', () => {
  const root = tempRepo({
    'kept.js': 'one\ntwo\n',
    'old name.js': 'gone\n',
    'image.bin': 'a\0b',
    '1\t2\ttabs.txt': 'x\n',
  })
  const git = (...args: string[]) => run(root, 'git', args)
  writeFileSync(join(root, 'kept.js'), 'one\nthree\nfour\n')
  writeFileSync(join(root, 'image.bin'), 'a\0c')
  writeFileSync(join(root, '1\t2\ttabs.txt'), 'y\n')
  writeFileSync(join(root, 'año.js'), 'new\n')
  rmSync(join(root, 'old name.js'))
  git('add', '-A')
  const tree = git('write-tree')
  const { files, stat } = treeChanges(root, 'HEAD', tree)
  const range = ['--no-renames', 'HEAD', tree]
  expect(files.map(({ status, path }) => `${status}\t${path}`)).toEqual(
    git('diff', '--name-status', ...range).split('\n'),
  )
  expect(
    files.map(({ insertions, deletions, path }) =>
      [insertions ?? '-', deletions ?? '-', path].join('\t'),
    ),
  ).toEqual(git('diff', '--numstat', ...range).split('\n'))
  expect(stat).toBe(git('diff', '--stat', ...range))
  expect(treeChanges(root, tree, tree)).toEqual({ stat: '', files: [] })
})
