// Only the runner receives permission to introduce a mistake in its copy.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { BRANCH } from './angles-fixture.js'
import { failure, project } from './qa-fixture.js'

it('proves a missing test in the copy and clears the case when the test notices the mistake', async () => {
  const source = "echo 'one space'\n"
  const { f, run, view } = await project(undefined, 1, {
    criteria: ['Test that a title keeps one space.'],
    titleScript: source,
  })
  const command = [
    "echo 'echo joined' > titles.sh || exit 125",
    'sh test.sh',
    'case $? in 0) echo missed; exit 1 ;; 1) exit 0 ;; *) exit 125 ;; esac',
  ].join('\n')
  const result = await run({
    split: 'copy',
    'reader-1': {
      answers: [
        { ...failure, location: 'test.sh:1', evidence: 'Line 1 accepts any title.', command },
      ],
    },
  })
  expect(result).toMatchObject({
    state: 'failed',
    cases: [{ outcome: 'accepted', command, exit: 1, output: 'missed' }],
  })
  const prompt = readFileSync(f.log, 'utf8')
    .split('\n')
    .find((line) => line.startsWith('{"name":"reader-1"'))
  expect(prompt).toContain('may edit files and run the project tests')
  expect(prompt).toContain('Passing belongs to the project checks')
  expect(git(f.root, ['show', `${BRANCH}:titles.sh`])).toBe(source.trim())
  expect(git(f.root, ['show', `${BRANCH}:test.sh`])).toBe('true')
  git(f.root, ['switch', '-q', BRANCH])
  writeFileSync(join(f.root, 'test.sh'), "sh titles.sh | grep -qx 'one space'\n")
  git(f.root, ['commit', '-qam', 'test: check the space between words'])
  view.headRefOid = git(f.root, ['rev-parse', 'HEAD'])
  git(f.root, ['switch', '-q', '-'])
  const rerun = await run({ split: 'copy' })
  expect(rerun.cases[0]).toMatchObject({ command, exit: 0, outcome: 'passed' })
  expect(git(f.root, ['show', `${BRANCH}:titles.sh`])).toBe("echo 'one space'")
})
