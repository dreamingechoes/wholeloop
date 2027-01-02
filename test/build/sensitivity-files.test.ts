// A new test often lives in a file that cannot be loaded without the change (#494). That is proof
// when this file is the cause, and only then.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { silenceOnBase } from '../../src/build/sensitivity-trial.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { fakeGh, SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as git, repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'code-titles'
const NODE = 'node --test --test-reporter=spec'
const CODES = "module.exports = (v) => v.split(' ').map((w) => w[0].toUpperCase()).join('')\n"
const file = (...lines: string[]) =>
  ["const test = require('node:test')", "const assert = require('node:assert')", ...lines, ''].join(
    '\n',
  )
const TITLES = file("test('trims titles', () => assert.equal(' a '.trim(), 'a'))")
const CODED = file(
  "const code = require('./codes')",
  "test('codes a title', () => assert.equal(code('a b'), 'AB'))",
)
const PLAIN = file("test('codes a title', () => assert.equal('ab'.toUpperCase(), 'AB'))")
/** Loads a module that does not exist until the change adds it. */
const loads = (module: string, name: string) =>
  file(`require('./${module}')`, `test('${name}', () => {})`)

/** Prints what another runner printed, for the files that it finds. */
const recorded = (
  output: string,
) => `if [ -f codes.js ]; then echo '✓ trims titles'; echo '✓ codes a title'
elif [ -f codes.test.js ]; then cat '${output}'; exit 1
else echo '✓ trims titles'; fi`

/** One started build serves every case with the same criteria. Each case brings its own check. */
const started = (...tests: string[]) =>
  repeatFixture(
    async () => {
      const root = tempRepo({
        '.wholeloop/config.json': JSON.stringify({
          approvals: 'spec',
          setup: 'sh "$WHOLELOOP_TEST_CASE/setup"',
          checks: [
            {
              name: 'test',
              command: 'pwd >> "$WHOLELOOP_TEST_CASE/runs"; . "$WHOLELOOP_TEST_CASE/check"',
            },
          ],
        }),
        'titles.test.js': TITLES,
      })
      const origin = tempDir()
      git(origin, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
      git(root, 'git', ['remote', 'add', 'origin', origin])
      const gh = fakeGh()
      const own = isolatedClientEnv()
      const store = tempDir()
      const folder = tempDir()
      const env = {
        ...own,
        WHOLELOOP_HOME: store,
        PATH: [gh.bin, own.PATH].join(delimiter),
        WHOLELOOP_TEST_CASE: folder,
      }
      const wl = async (...args: string[]) => {
        const io = memoryIo(root, env)
        const code = await run(args, io)
        return { code, out: [...io.stdout, ...io.stderr].join('\n') }
      }
      const ready = async (...args: string[]) => {
        const { code, out } = await wl(...args)
        expect(code, out).toBe(0)
      }
      writeFileSync(join(folder, 'check'), NODE)
      writeFileSync(join(folder, 'setup'), '')
      await ready('plan', 'start', SLUG, '--type', 'feat', 'Give each title a code')
      const criteria = tests.map((name) => `- [ ] ${name} — checked by test "${name}"`)
      writeFileSync(
        specPath(root, SLUG),
        SPEC.replace(/slug: .*/, `slug: ${SLUG}`).replace(
          /- \[ \] .*checked by.*/,
          criteria.join('\n'),
        ),
      )
      await ready('plan', 'approve', SLUG)
      await ready('build', 'start', SLUG)
      const state = findRun(store, root, SLUG)
      const work = join(root, state?.worktree ?? '')
      return { root, origin, store, folder, work, id: state?.id ?? '', bin: gh.bin, wl }
    },
    ({ root, origin, store, folder }) => [root, origin, store, folder],
  )
const one = started('codes a title')
const two = started('codes a title', 'keeps the rest')
const old = started('codes a title', 'trims titles')

interface Change {
  added: Record<string, string>
  check?: string
  setup?: string
  flags?: string[]
}

async function build({ added, check, setup, flags = [] }: Change, prepared = one) {
  const { store, folder, work, id, bin, wl } = await prepared()
  for (const [name, text] of Object.entries(added)) writeFileSync(join(work, name), text)
  if (check) writeFileSync(join(folder, 'check'), check)
  if (setup) writeFileSync(join(folder, 'setup'), setup)
  writeFileSync(join(folder, 'runs'), '')
  const checked = await wl('check', '--for', SLUG, ...flags)
  const record = readRun(store, id).find((event) => event.type === 'check.recorded')
  const trials = readFileSync(join(folder, 'runs'), 'utf8')
    .split('\n')
    .filter((cwd) => cwd.includes('wl-sensitivity-'))
  expect(trials.filter((cwd) => existsSync(cwd))).toEqual([])
  return {
    wl,
    checked,
    trials: trials.length,
    proofs: record?.criteria?.map(({ sensitivity }) => sensitivity?.[0]),
    body: () => readFileSync(join(bin, 'body.md'), 'utf8'),
  }
}

const ON_BASE = 'case $(pwd) in *wl-sensitivity-*)'
const added = { 'codes.js': CODES, 'codes.test.js': CODED }
const unloaded = { status: 'sensitive', base: 'not reported', change: 'passed' }

describe('a test in a new file', () => {
  it('proves the change at the first attempt, and the pull request says how', async () => {
    const f = await build({ added })
    const said = 'test "codes a title" cannot load without the change, passes with it'
    expect(f.checked.code, f.checked.out).toBe(0)
    expect(f.checked.out).toContain(said)
    expect(f.proofs).toMatchObject([unloaded])
    expect(f.trials).toBe(2)
    expect((await f.wl('build', 'commit', SLUG, '--message', 'feat: add codes')).code).toBe(0)
    const pr = await f.wl('pr', SLUG)
    expect(pr.code, pr.out).toBe(0)
    expect(f.body()).toContain(said)
  })

  it.each(['jest', 'vitest'])('is recognised in what %s prints', async (runner) => {
    const output = join(process.cwd(), 'test/fixtures/outputs', `${runner}-unloaded.txt`)
    const f = await build({ added, check: recorded(output) })
    expect(f.checked.code, f.checked.out).toBe(0)
    expect(f.proofs).toMatchObject([unloaded])
  })

  it('is told apart from others, each with its own trial', async () => {
    const rest = { 'long.js': '', 'long.test.js': loads('long', 'keeps the rest') }
    const f = await build({ added: { ...added, ...rest } }, two)
    expect(f.checked.code, f.checked.out).toBe(0)
    expect(f.proofs).toMatchObject([unloaded, unloaded])
    expect(f.trials).toBe(4)
  })

  it('does not take the silence of a runner that stops for its own', async () => {
    // As with a compiler before the tests: one file that fails leaves all the others unnamed.
    const check = `echo '✓ files found'; [ ! -f codes.test.js ] || [ -f codes.js ] || exit 1; ${NODE}`
    const rest = { 'plain.test.js': loads('titles.test', 'keeps the rest') }
    const f = await build({ added: { ...added, ...rest }, check }, two)
    expect(f.proofs).toMatchObject([unloaded, { status: 'insensitive', base: 'passed' }])
    expect(f.checked.code).toBe(1)
  })

  it('leaves an old test of the same file as it was', async () => {
    const grown = `${TITLES}const code = require('./codes')\ntest('codes a title', () => assert.equal(code('a b'), 'AB'))\n`
    const f = await build({ added: { 'codes.js': CODES, 'titles.test.js': grown } }, old)
    expect(f.proofs?.[0]).toMatchObject(unloaded)
    expect(f.proofs?.[1]).toMatchObject({ status: 'not tried' })
  })
})

describe('what is no proof', () => {
  const other = { 'other.js': '', 'other.test.js': loads('other', 'something else') }
  const slow = `[ -f codes.js ] || sleep 9; ${NODE}`
  const lost = `${ON_BASE} echo '✖ lost.test.js'; echo "Error: Cannot find module './lost'"; exit 1;; esac; ${NODE}`
  // The second test fails and is named, and the runner says nothing about the first.
  const stops = `${NODE} > out; code=$?; [ $code = 0 ] || sed -i.bak '/codes a title/d' out; cat out; rm -f out out.bak; exit $code`
  const inside = file(
    "test('codes a title', () => {})",
    "test('codes two titles', () => assert.equal(require('./codes')('a b'), 'AB'))",
  )
  const cases: [string, Change, { trials: number; status?: string; says: string }][] = [
    [
      'another changed test file is the cause',
      { added: { ...added, ...other } },
      { trials: 2, says: "other.test.js, Error: Cannot find module './other'" },
    ],
    [
      'a base that fails by itself',
      { added, check: lost },
      { trials: 2, says: "lost.test.js, Error: Cannot find module './lost'" },
    ],
    [
      'a setup that fails',
      { added, setup: `${ON_BASE} exit 1;; esac` },
      { trials: 0, says: 'base setup did not pass' },
    ],
    [
      'a check that runs out of time',
      { added, check: slow, flags: ['--timeout', '1'] },
      { trials: 1, says: 'the base check timed out' },
    ],
    [
      'a test that passes on the base',
      { added: { 'codes.js': CODES, 'codes.test.js': PLAIN } },
      { trials: 1, status: 'insensitive', says: 'passes without the change' },
    ],
    [
      'a test after one that stopped the runner',
      { added: { 'codes.js': CODES, 'codes.test.js': inside }, check: stops },
      { trials: 1, says: 'another reason' },
    ],
  ]
  it.each(cases)('%s', async (_name, change, { trials, status = 'not tried', says }) => {
    const f = await build(change)
    expect(f.checked.code).toBe(1)
    expect(f.proofs).toMatchObject([{ status }])
    expect(f.checked.out).toContain(says)
    expect(f.trials).toBe(trials)
  })
})

it.each([
  [400, 180_000],
  [60_000, 300_000],
])('lets the code of before say nothing for longer than it took now: %i', (durationMs, silence) => {
  expect(silenceOnBase({ durationMs })).toBe(silence)
})
