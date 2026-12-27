// A build removes files, or stops tracking them, through wl, so it never needs a refused
// command for a deletion its spec requires (#286).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

async function prepareBuilding() {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      worktrees: 'off',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
    }),
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
    'titles.test.js': titleTests(
      "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))",
    ),
    'old.txt': 'old\n',
    'generated.txt': 'generated\n',
    'docs/keep.md': '# keep\n',
  })
  const store = tempDir()
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: store }
  const wl = async (...args: string[]) => {
    const out = memoryIo(repo, env)
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  await wl('plan', 'start', SLUG, '--type', 'fix', 'Remove the old file')
  writeFileSync(
    specPath(repo, SLUG),
    SPEC.replace(
      "'a  b' becomes 'a b' — checked by test \"collapses spaces\"",
      'Old file is removed — checked by command "test ! -e old.txt"',
    ),
  )
  expect((await wl('plan', 'approve', SLUG)).code).toBe(0)
  expect((await wl('build', 'start', SLUG)).code).toBe(0)
  return { repo, store, wl }
}

const building = repeatFixture(prepareBuilding, ({ repo, store }) => [repo, store])

it('removes tracked and untracked files, or untracks one with --keep', async () => {
  const { repo, wl } = await building()
  writeFileSync(join(repo, 'scratch.txt'), 'temporary\n')
  const removed = await wl('build', 'remove', SLUG, 'old.txt', 'scratch.txt')
  expect(removed.code, removed.err).toBe(0)
  expect(removed.out).toBe(
    'Removed old.txt.\nRemoved scratch.txt.\nNext: run wl check --for ' + SLUG + '.',
  )
  expect(existsSync(join(repo, 'old.txt'))).toBe(false)
  expect(existsSync(join(repo, 'scratch.txt'))).toBe(false)
  const kept = JSON.parse(
    (await wl('build', 'remove', SLUG, 'generated.txt', '--keep', '--json')).out,
  )
  expect(kept).toMatchObject({ removed: [{ path: 'generated.txt', kept: true }] })
  expect(existsSync(join(repo, 'generated.txt'))).toBe(true)
  writeFileSync(join(repo, '.gitignore'), 'generated.txt\n')
  expect((await wl('check', '--for', SLUG)).code).toBe(0)
  const finish = await wl('build', 'finish', SLUG)
  expect(finish.out).toContain('old.txt')
  expect(finish.out).toContain('generated.txt')
  expect(
    (await wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')).code,
  ).toBe(0)
  const files = sh(repo, 'git', ['ls-tree', '-r', '--name-only', 'HEAD'])
  expect(files).not.toContain('old.txt')
  expect(files).not.toContain('generated.txt')
  expect(files).toContain('docs/keep.md')
})

it.each([
  [['../outside.txt'], 'is outside the build'],
  [['.wholeloop/config.json'], 'is in .wholeloop/'],
  [['docs'], 'is a directory'],
  [['missing.txt'], 'does not exist'],
  [['old.txt', 'missing.txt'], 'does not exist'],
])('refuses %j without changing anything', async (paths, problem) => {
  const { repo, wl } = await building()
  mkdirSync(join(repo, 'docs'), { recursive: true })
  const before = sh(repo, 'git', ['status', '--short'])
  const result = await wl('build', 'remove', SLUG, ...paths)
  expect(result.code).toBe(3)
  expect(result.err).toContain('Nothing was removed:')
  expect(result.err).toContain(problem)
  expect(sh(repo, 'git', ['status', '--short'])).toBe(before)
  expect(existsSync(join(repo, 'old.txt'))).toBe(true)
})

it('refuses --keep for an untracked file, and removal outside a build', async () => {
  const { repo, wl } = await building()
  writeFileSync(join(repo, 'scratch.txt'), 'temporary\n')
  expect((await wl('build', 'remove', SLUG, 'scratch.txt', '--keep')).err).toContain(
    'is not tracked, so --keep has nothing to do',
  )
  expect((await wl('build', 'remove', SLUG)).code).toBe(2)
  expect((await wl('build', 'remove', SLUG, 'scratch.txt', 'old.txt')).code).toBe(0)
  expect((await wl('check', '--for', SLUG)).code).toBe(0)
  const committed = await wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  expect(committed.code, committed.err).toBe(0)
  const late = await wl('build', 'remove', SLUG, 'generated.txt')
  expect(late.code).toBe(3)
  expect(late.err).toContain('files are removed while building')
})
