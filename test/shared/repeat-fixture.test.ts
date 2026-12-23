// The cases of a file share one prepared folder. Whatever one of them leaves must not reach the next.
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { repeatFixture, tempDir } from '../helpers/temp.js'

const fixture = repeatFixture(
  async () => {
    const root = tempDir()
    mkdirSync(join(root, 'objects', 'aa'), { recursive: true })
    mkdirSync(join(root, 'empty'))
    writeFileSync(join(root, 'objects', 'aa', 'one'), 'object')
    writeFileSync(join(root, 'title'), 'first')
    writeFileSync(join(root, 'hook'), '#!/bin/sh\n', { mode: 0o755 })
    symlinkSync('title', join(root, 'link'))
    return { root }
  },
  ({ root }) => [root],
)
const shown = (root: string) =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const path = join(root, name)
      const entry = lstatSync(path)
      const content = entry.isSymbolicLink()
        ? readlinkSync(path)
        : entry.isFile()
          ? readFileSync(path, 'utf8')
          : 'folder'
      return [name, (entry.mode & 0o777).toString(8), content]
    })

const CHANGES: [string, (at: (name: string) => string) => void][] = [
  [
    'an edit with the same size and date',
    (at) => {
      const { atime, mtime } = lstatSync(at('title'))
      writeFileSync(at('title'), 'other')
      utimesSync(at('title'), atime, mtime)
    },
  ],
  ['a new file and folder', (at) => mkdirSync(at('new/deep'), { recursive: true })],
  ['a removed folder', (at) => rmSync(at('objects'), { recursive: true })],
  ['a removed empty folder', (at) => rmSync(at('empty'), { recursive: true })],
  ['another mode', (at) => chmodSync(at('hook'), 0o644)],
  [
    'a file where a folder was',
    (at) => {
      rmSync(at('objects'), { recursive: true })
      writeFileSync(at('objects'), 'file')
    },
  ],
  [
    'a folder where a file was',
    (at) => {
      rmSync(at('title'))
      mkdirSync(at('title/deep'), { recursive: true })
    },
  ],
  [
    'a link to another place',
    (at) => {
      rmSync(at('link'))
      symlinkSync('hook', at('link'))
    },
  ],
  ['nothing left', (at) => rmSync(at('.'), { recursive: true })],
]
it.each(CHANGES)('starts from the prepared folder after %s', async (_name, change) => {
  const { root } = await fixture()
  const before = shown(root)
  change((name) => join(root, name))
  expect(existing(root)).not.toEqual(before)
  await fixture()
  expect(shown(root)).toEqual(before)
  expect(before).toContainEqual(['title', '644', 'first'])
  // A file that no case touched stays where it was, which is what makes this cheap.
  const { ino } = lstatSync(join(root, 'hook'))
  await fixture()
  expect(lstatSync(join(root, 'hook')).ino).toBe(ino)
})

const existing = (root: string) =>
  lstatSync(root, { throwIfNoEntry: false }) ? shown(root) : undefined
