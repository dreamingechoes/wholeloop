// A check that rewrites files never costs an attempt, and runs again on what it rewrote (#284, #703).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { workingTree } from '../../src/build/tree.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { repeatFixture, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

// The build copies titles.js to out.txt, committed before it was ignored, like a generated map
// left tracked: the base build leaves it as committed, and the change makes the check rewrite it.
const BASE = 'module.exports = (value) => value.trim()\n'
const GENERATE = "require('node:fs').copyFileSync('titles.js', 'out.txt')"

async function prepareBuilding() {
  const repo = tempRepo({
    '.wholeloop/config.json': `${JSON.stringify({
      worktrees: 'off',
      checks: [
        { name: 'test', command: 'node titles.test.js' },
        { name: 'build', command: `node -e "${GENERATE}"` },
      ],
    })}\n`,
    'package.json': JSON.stringify({
      name: 'fixture',
      scripts: { test: 'node --test' },
    }),
    'titles.js': BASE,
    'titles.test.js': titleTests(),
    'out.txt': BASE,
  })
  writeFileSync(join(repo, '.gitignore'), 'out.txt\n')
  sh(repo, 'git', ['add', '.gitignore'])
  sh(repo, 'git', ['commit', '--quiet', '-m', 'chore: ignore out.txt'])
  const store = tempDir()
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: store }
  const io = () => memoryIo(repo, env)
  const wl = async (...args: string[]) => {
    const out = io()
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  await wl('plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles')
  writeFileSync(specPath(repo, SLUG), SPEC)
  expect((await wl('plan', 'approve', SLUG)).code).toBe(0)
  expect((await wl('build', 'start', SLUG)).code).toBe(0)
  writeFileSync(
    join(repo, 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
  writeFileSync(
    join(repo, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  )
  return { repo, store, wl }
}

const building = repeatFixture(prepareBuilding, ({ repo, store }) => [repo, store])

it('records the tree the checks left, names what they rewrote, and costs no attempt', async () => {
  const { repo, store, wl } = await building()
  const checked = await wl('check', '--for', SLUG)
  expect(checked.code, checked.out + checked.err).toBe(0)
  expect(checked.out).toContain('out.txt changed while the checks ran, so they run again.')
  expect(checked.out).toContain(
    'out.txt is in .gitignore but still tracked; removing it from the index stops this.',
  )
  // The proof that the tests fail without the change is about the files of the second round too.
  const { lastCheck } = findRun(store, repo, SLUG) ?? {}
  expect(lastCheck).toMatchObject({
    tree: workingTree(repo),
    criteria: [
      { status: 'passed', sensitivity: [{ test: 'collapses spaces', status: 'sensitive' }] },
    ],
  })
  // A second change makes the next check rewrite the file again, for the JSON.
  writeFileSync(
    join(repo, 'titles.js'),
    `${readFileSync(join(repo, 'titles.js'), 'utf8')}// json\n`,
  )
  const json = JSON.parse((await wl('check', '--for', SLUG, '--json')).out)
  expect(json).toMatchObject({ changedByChecks: ['out.txt'], ignoredButTracked: ['out.txt'] })
  const finish = await wl('build', 'finish', SLUG)
  expect(finish.code, finish.out).toBe(0)
  expect(finish.out).not.toContain('Files changed after the last check')
  expect(
    (await wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')).code,
  ).toBe(0)
  expect(sh(repo, 'git', ['show', 'HEAD:out.txt'])).toContain("replace(/ +/g, ' ')")
  expect(findRun(store, repo, SLUG)?.attempts).toBe(2)
})

it('still catches a change made after the check', async () => {
  const { repo, wl } = await building()
  expect((await wl('check', '--for', SLUG)).code).toBe(0)
  writeFileSync(
    join(repo, 'titles.js'),
    `${readFileSync(join(repo, 'titles.js'), 'utf8')}// later\n`,
  )
  const finish = await wl('build', 'finish', SLUG)
  expect(finish.out).toContain('Files changed after the last check')
  expect(
    (await wl('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')).code,
  ).toBe(3)
})
