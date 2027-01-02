// A version adds to the repository only what it writes otherwise than the one before (#785).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { tempDir } from '../helpers/temp.js'
import { filesOf, keptVersions, readKept, versionBefore, writeKept } from './kept.js'

const first = (version: string) =>
  new Map([
    ['records/version.json', `{"wl":"${version}"}`],
    ['records/one.json', 'one'],
    ['work/guide.md', 'a long guide'],
    ['work/other/guide.md', 'a long guide'],
  ])
const write = (kept: string, version: string, texts: Map<string, string>) =>
  writeKept(join(kept, version), version, texts, kept)

it('keeps each text once, and nothing of a version that writes the same', () => {
  const kept = tempDir()
  write(kept, '0.9.0', first('0.9.0'))
  expect(filesOf(join(kept, '0.9.0'))).toEqual([
    'records/one.json',
    'records/version.json',
    'same.json',
    'work/guide.md',
  ])
  expect(readKept('0.9.0', kept)).toEqual(first('0.9.0'))
  expect(write(kept, '0.9.1', first('0.9.1'))).toBe(0)
  expect(existsSync(join(kept, '0.9.1'))).toBe(false)
})

it('keeps only what changed, and reads all of it', () => {
  const kept = tempDir()
  write(kept, '0.9.0', first('0.9.0'))
  const second = first('0.10.0')
  second.set('records/one.json', 'one, with a new field')
  second.set('records/two.json', 'a long guide')
  second.delete('work/other/guide.md')
  expect(write(kept, '0.10.0', second)).toBe(3)
  expect(filesOf(join(kept, '0.10.0'))).toEqual(['records/one.json', 'same.json'])
  expect(JSON.parse(readFileSync(join(kept, '0.10.0', 'same.json'), 'utf8'))).toEqual({
    from: '0.9.0',
    without: ['work/other/guide.md'],
    copies: { 'records/two.json': 'work/guide.md' },
  })
  expect(readKept('0.10.0', kept)).toEqual(second)
  // By their numbers, and not as texts.
  expect(keptVersions(kept)).toEqual(['0.9.0', '0.10.0'])
  expect(versionBefore('0.11.0', kept)).toBe('0.10.0')
  // The one before stays as it was.
  expect(readKept('0.9.0', kept)).toEqual(first('0.9.0'))
})
