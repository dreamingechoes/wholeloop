// What a missing command prints and returns depends on the shell and on what starts it, so each case
// runs for real.
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { couldNotRun } from '../../src/check/missing.js'
import { runChecks } from '../../src/check/run.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { repeatFixture, tempRepo } from '../helpers/temp.js'

const project = repeatFixture(
  async () => {
    const dir = tempRepo({
      'package.json': JSON.stringify({ name: 'fixture', scripts: { lint: 'absent-linter .' } }),
      'locked.sh': 'echo never\n',
      'calls.sh': 'absent-linter .\n',
      'goes-on.sh': 'absent-linter .\nexit 3\n',
      'suite.js': "console.log('sh: helper: command not found')\nprocess.exit(1)\n",
    })
    chmodSync(join(dir, 'locked.sh'), 0o644)
    return dir
  },
  (dir) => [dir],
)

it.each([
  ['a command that does not exist', 'absent-linter .', 'absent-linter was not found'],
  ['a file that does not exist', './absent.sh', './absent.sh was not found'],
  ['a file without permission', './locked.sh', './locked.sh has no permission to run'],
  ['a package script', 'npm run lint', 'absent-linter was not found'],
  ['a script that ends there', 'sh calls.sh', 'absent-linter was not found'],
  ['a script that goes on and fails', 'sh goes-on.sh', undefined],
  ['a suite that prints the same words', 'node suite.js', undefined],
  ['a suite that fails', 'node -e "process.exit(1)"', undefined],
])('tells %s apart', async (_, command, missing) => {
  const report = await runChecks([{ name: 'lint', command }], {
    cwd: await project(),
    env: isolatedClientEnv(),
    timeoutMs: 120_000,
  })
  expect(report.passed).toBe(false)
  expect(report.checks[0]?.couldNotRun).toBe(missing)
})

it.each([
  [
    'GNU make',
    2,
    'make: absent-linter: No such file or directory\nmake: *** [Makefile:2: lint] Error 127',
    'absent-linter was not found',
  ],
  [
    'the make of macOS',
    2,
    'make: absent-linter: No such file or directory\nmake: *** [lint] Error 1',
    'absent-linter was not found',
  ],
  [
    'a make whose command failed',
    2,
    'a.js: No such file or directory\nmake: *** [test] Error 1',
    null,
  ],
  [
    'a shell that names its line',
    127,
    'sh: 1: absent-linter: not found',
    'absent-linter was not found',
  ],
  ['a code without a message', 127, 'Bye.', 'its command was not found'],
  ['a timeout', null, 'sh: absent-linter: command not found', null],
])('reads %s', (_, code, output, expected) => {
  expect(couldNotRun(code, output)).toBe(expected)
})
