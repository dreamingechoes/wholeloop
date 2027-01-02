// The comparison of what was tried with what is published (#817). One letter in any kind of file has to stop it.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { allowedIn, entriesOf, type MayDiffer, report } from '../../scripts/same-package.mjs'
import { tempDir } from '../helpers/temp.js'

const LIST: MayDiffer = allowedIn(JSON.parse(readFileSync('scripts/may-differ.json', 'utf8')))
/** Longer than what the first form of this kind of file has room for, so it is written in another way. */
const LONG = `schemas/${'a-long-name/'.repeat(16)}one.json`
const files = (version: string): Record<string, string> => ({
  'package.json': JSON.stringify({ name: 'wholeloop', version }),
  'README.md': `See v${version}`,
  'CHANGELOG.md': `## ${version}`,
  LICENSE: 'MIT',
  // Another 1.0.0 that was always there, and is not the number of this version.
  'dist/wl.mjs': `const version = '${version}', format = '1.0.0'\n`,
  'dist/core.mjs': `export const version = '${version}'\n`,
  'skills/wl-build/SKILL.md': 'Run wl check.',
  'guides/wl-build/build.md': 'Change only what was asked.',
  'recipes/github/recipe.json': '{}',
  'adapters/claude/README.md': 'How it works.',
  'schemas/run@1.json': '{"type":"object"}',
  'conventions/node/convention.json': '{}',
  [LONG]: '{}',
})

/** A package as npm makes it, with something done to its folder before. */
function packed(version: string, change: (folder: string) => void = () => {}) {
  const place = tempDir()
  const folder = join(place, 'package')
  for (const [path, text] of Object.entries(files(version))) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), text)
  }
  change(folder)
  const list = execFileSync('find', ['package', '!', '-type', 'd'], {
    cwd: place,
    encoding: 'utf8',
  })
  const file = join(place, 'package.tgz')
  execFileSync('tar', ['-czf', file, ...list.trim().split('\n').sort()], {
    cwd: place,
    // macOS adds a file of its own beside each one that has attributes.
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  return file
}
const compare = (before: string, after: string) => report(before, after, LIST)

it('accepts only the number of the version where it has to be', () => {
  const { same, lines } = compare(packed('1.0.0-next.3'), packed('1.0.0'))
  const text = lines.join('\n')
  expect(text).toContain('| `dist/wl.mjs` | the number of the version | Yes |')
  expect(text).toContain('Compared 1.0.0-next.3 with 1.0.0: 13 files.')
  expect(text).toMatch(/- 1\.0\.0: sha512-[\w+/]{86}==/)
  expect(lines.at(-1)).toBe('SAME PASS')
  expect(same).toBe(true)
})

it('says that nothing is different between two builds with one number', () => {
  const { same, lines } = compare(packed('1.0.0-next.3'), packed('1.0.0-next.3'))
  expect(same).toBe(true)
  expect(lines).toContain('Nothing is different.')
})

const edit = (path: string) => (folder: string) =>
  writeFileSync(join(folder, path), `${readFileSync(join(folder, path), 'utf8')}.`)

it.each<readonly [string, string, (folder: string) => void]>([
  ...Object.keys(files('1.0.0'))
    .filter((path) => LIST[path]?.what !== 'page')
    .map((path) => [`a letter of ${path.slice(0, 40)}`, path, edit(path)] as const),
  ['a file that is missing', 'LICENSE', (folder: string) => rmSync(join(folder, 'LICENSE'))],
  [
    'a new file',
    'dist/more.mjs',
    (folder: string) => writeFileSync(join(folder, 'dist/more.mjs'), ''),
  ],
  ['another permission', 'LICENSE', (folder: string) => chmodSync(join(folder, 'LICENSE'), 0o755)],
  [
    'a link in the place of a file',
    'LICENSE',
    (folder: string) => {
      rmSync(join(folder, 'LICENSE'))
      symlinkSync('README.md', join(folder, 'LICENSE'))
    },
  ],
  [
    'the number in a file that had none before',
    'skills/wl-build/SKILL.md',
    (folder: string) => writeFileSync(join(folder, 'skills/wl-build/SKILL.md'), 'Run wl 1.0.0.'),
  ],
])('finds %s', (_name, path, change) => {
  const spaced =
    path === 'package.json'
      ? (folder: string) =>
          writeFileSync(join(folder, path), ` ${readFileSync(join(folder, path), 'utf8')}`)
      : change
  const { same, lines } = compare(packed('1.0.0-next.3'), packed('1.0.0', spaced))
  expect(same).toBe(false)
  expect(lines.filter((line) => line.endsWith('| **No** |'))).toEqual([
    expect.stringContaining(`| \`${path}\` |`),
  ])
  expect(lines.at(-1)).toMatch(/^SAME FAIL: 1 difference was not accepted/)
})

it.each(['skills/wl-build/SKILL.md', 'guides/wl-build/build.md', 'recipes/github/recipe.json'])(
  'does not let the list have %s',
  (path) => {
    expect(() => allowedIn({ [path]: { what: 'page', why: 'Only words.' } })).toThrow(
      `${path} can never differ`,
    )
  },
)

it('reads a path that is longer than the place for it, in both ways of writing it', () => {
  const file = packed('1.0.0')
  expect([...entriesOf(file).keys()]).toContain(`package/${LONG}`)
  /** One entry with its content, which is all that this reader looks at. */
  const entry = (name: string, kind: string, content: string) => {
    const head = Buffer.alloc(512)
    head.write(name.slice(0, 100))
    head.write('0000644', 100)
    head.write(content.length.toString(8).padStart(11, '0'), 124)
    head.write(kind, 156)
    const body = Buffer.alloc(Math.ceil(content.length / 512) * 512)
    body.write(content)
    return Buffer.concat([head, body])
  }
  const path = `package/${LONG}`
  writeFileSync(
    file,
    gzipSync(
      Buffer.concat([
        ...[entry('././@LongLink', 'L', `${path}\0`), entry(path, '0', '{}')],
        ...[entry('package/LICENSE', '0', 'MIT'), Buffer.alloc(1024)],
      ]),
    ),
  )
  expect([...entriesOf(file).keys()]).toEqual([path, 'package/LICENSE'])
})
