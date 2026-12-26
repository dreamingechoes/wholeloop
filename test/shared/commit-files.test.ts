// A commit never changes, so what it has is asked of Git once. A branch is asked every time.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fileAt, filesAt } from '../../src/shared/commit-files.js'
import { git } from '../../src/shared/git.js'
import { tempRepo } from '../helpers/temp.js'

it('reads the files of wl in a commit, and keeps them apart from the ones of the next commit', () => {
  const path = '.wholeloop/config.json'
  const repo = tempRepo({
    [path]: '{"chain":"on"}',
    '.wholeloop/guides/a/plan.md': 'A',
    'x.js': '',
  })
  const first = git(repo, ['rev-parse', 'HEAD'])
  expect(filesAt(repo, first)).toEqual([path, '.wholeloop/guides/a/plan.md'])
  expect(filesAt(repo, first, '.wholeloop/guides')).toEqual(['.wholeloop/guides/a/plan.md'])
  expect(fileAt(repo, 'HEAD', path)).toBe('{"chain":"on"}')

  writeFileSync(join(repo, path), '{"chain":"off"}')
  git(repo, ['commit', '--all', '--message', 'next'])
  expect(fileAt(repo, 'HEAD', path)).toBe('{"chain":"off"}')
  expect(fileAt(repo, first, path)).toBe('{"chain":"on"}')
  expect(fileAt(repo, first, '.wholeloop/none.md')).toBeNull()
  // Nothing is asked again for a commit that is known, even where Git no longer answers.
  expect(fileAt('/', first, path)).toBe('{"chain":"on"}')
  expect(() => filesAt(repo, 'f'.repeat(40))).toThrow()
})
