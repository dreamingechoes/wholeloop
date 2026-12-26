// What a person reads of a change that alters its own checks, and the tests that it lost (#664).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SLUG, titleTests } from '../helpers/flow.js'
import { built, COLLAPSES, LIES, pkg, RIGHT, WRONG } from './altered-fixture.js'

const NOT_THE_SAME = 'sensitivity not tried: the check is not the same as in the base'

it('refuses nothing with a person, who reads it in the pull request too', async () => {
  const files = { 'package.json': pkg('node --test titles.test.js') }
  const change = { ...WRONG, 'package.json': pkg(`printf '${LIES}'`) }
  // Also where a fix needs the proof of a test, which a check that changed cannot give.
  const f = await built(files, change, { 'test-sensitivity': 'required' })
  expect(await f.must('check', '--for', SLUG)).toContain(NOT_THE_SAME)
  await f.must('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  await f.must('pr', SLUG, '--no-wait')
  const body = JSON.parse(readFileSync(join(f.gh.bin, 'pr-record.json'), 'utf8')).body
  expect(body).toContain(
    '### How it is checked\nThis change alters how it is checked:\n- package.json: test runs something else (test)\n',
  )
  // Said once, and not again as something that the spec does not mention.
  expect(body).not.toContain('### Worth a look')
  const { work } = JSON.parse(await f.must('view', '--json'))
  expect(work).toMatchObject([
    { slug: SLUG, altered: ['package.json: test runs something else (test)'] },
  ])
})

it('keeps the proof, and says nothing, when another part of the same file changes', async () => {
  const f = await built(
    { 'package.json': pkg('node --test titles.test.js') },
    { ...RIGHT, 'package.json': pkg('node --test titles.test.js', { description: 'Titles' }) },
  )
  const checked = await f.must('check', '--for', SLUG)
  expect(checked).not.toContain('alters how it is checked')
  expect(checked).toContain('fails without the change, passes with it')
})

it('names the tests that the base ran and the change does not', async () => {
  const TEST = 'node --test'
  const f = await built(
    {
      'package.json': pkg(TEST),
      'titles.test.js': titleTests("test('keeps accents', () => assert.equal(title(' á '), 'á'))"),
      'old.test.js': "require('node:test').test('an old rule', () => {})\n",
      // It stays, and does not hide that the other one with its name went.
      'more.test.js': "require('node:test').test('an old rule', () => {})\n",
    },
    {
      ...RIGHT,
      'titles.test.js': titleTests(COLLAPSES).replace(
        "test('trims titles',",
        "test.skip('trims titles',",
      ),
      'old.test.js': null,
    },
  )
  const checked = await f.must('check', '--for', SLUG)
  expect(checked).toContain(`This change alters how it is checked:
  old.test.js: 1 test no longer runs: an old rule (test)
  titles.test.js: 1 test no longer runs: keeps accents (test)
  titles.test.js: 1 test is now skipped: trims titles (test)`)
  // The check itself is the same, so the new test still proves the change.
  expect(checked).toContain('fails without the change, passes with it')
})

it('names a deleted test file when the names of the tests cannot be read', async () => {
  const f = await built(
    { 'quiet.sh': 'exit 0\n', 'old.test.js': '// a rule\n' },
    { ...RIGHT, 'old.test.js': null },
    { checks: [{ name: 'quiet', command: 'sh quiet.sh' }], 'test-sensitivity': 'off' },
  )
  const checked = await f.wl('check', '--for', SLUG)
  expect(checked.out).toContain('  old.test.js: its tests were deleted\n')
})
