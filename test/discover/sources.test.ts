// A brief is refused when it cites a file or a line that is not there, and only then (#456).
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { citedIssues, sourceProblems } from '../../src/discover/sources.js'
import { tempDir } from '../helpers/temp.js'

const root = tempDir()
mkdirSync(join(root, 'src'))
mkdirSync(join(root, 'docs'))
writeFileSync(join(root, 'src', 'export.ts'), 'one\ntwo\nthree\n')
writeFileSync(join(root, 'docs', 'my notes.md'), 'one\ntwo')
writeFileSync(join(root, 'Makefile'), 'all:\n')
writeFileSync(join(root, 'empty.ts'), '')
const elsewhere = tempDir()
writeFileSync(join(elsewhere, 'secret.ts'), 'one\n')
symlinkSync(join(elsewhere, 'secret.ts'), join(root, 'src', 'link.ts'))

describe('a cited source', () => {
  it.each([
    ['a file and line', 'src/export.ts:3'],
    ['a range', 'src/export.ts:1-3'],
    ['a range with a dash', 'src/export.ts:1–3'],
    ['a line and column', 'src/export.ts:2:5'],
    ['a quoted place', '`src/export.ts:2`, the handler.'],
    ['a link', '[the handler](src/export.ts:2)'],
    ['a quoted name with a space', '`docs/my notes.md:2`'],
    ['a file without extension', 'Makefile:1'],
    ['an absolute path inside the repository', join(root, 'src/export.ts:1')],
    ['a URL with a port', 'http://localhost:3000 and https://example.com:8080/cards:12'],
    ['a host with a port', 'example.com:8080, localhost:3000 and 127.0.0.1:5432'],
    ['a command', '`docker run -p 80:80 library/node:22 src/gone.ts:9` printed twelve.'],
    ['a time and a version', 'the owner, at 10:30, on node:22'],
    ['prose', 'the export handler, lines 40 to 75'],
    ['an issue', '#12'],
  ])('accepts %s', (_name, source) => {
    expect(sourceProblems(root, `It holds. Source: ${source}`)).toEqual([])
  })

  it.each([
    ['a missing file', 'src/gone.ts:1', 'src/gone.ts:1 is not a file of the repository'],
    ['a missing file at the root', 'gone.ts:1', 'gone.ts:1 is not a file of the repository'],
    ['a folder', './src:1', './src:1 is not a file of the repository'],
    ['a line past the end', 'src/export.ts:4', 'is past the end of the file, which has 3 lines'],
    ['a range past the end', 'src/export.ts:2-9', 'src/export.ts:2-9 is past the end'],
    ['a range backwards', 'src/export.ts:3-1', 'is not a range of lines'],
    ['line zero', 'src/export.ts:0', 'is not a range of lines'],
    ['an empty file', 'empty.ts:1', 'is past the end of the file, which has 0 lines'],
    ['a path outside', '../other/file.ts:1', 'is outside the repository'],
    ['an absolute path outside', '/etc/hosts:1', 'is outside the repository'],
    ['a link that leads outside', 'src/link.ts:1', 'is outside the repository'],
    ['the second of two', 'src/export.ts:1 and src/gone.ts:7', 'src/gone.ts:7 is not a file'],
  ])('refuses %s and names the finding', (_name, source, problem) => {
    const problems = sourceProblems(root, `It holds. Source: ${source}`)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(problem)
    expect(problems[0]).toContain(': It holds. Source: ')
  })

  it('looks only after "Source:"', () => {
    expect(sourceProblems(root, 'Nothing reads gone.ts:4. Source: the owner')).toEqual([])
  })
})

it.each([
  ['#12 and (#7).', [{ number: 12 }, { number: 7 }]],
  [
    'https://github.com/example/fixture/issues/9.',
    [{ url: 'https://github.com/example/fixture/issues/9' }],
  ],
  ['page#3, src/a.ts and issue twelve', []],
])('reads the issues of %s', (source, expected) => {
  expect(citedIssues(source)).toEqual(expected)
})
