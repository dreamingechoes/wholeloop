// A build that changes its own checks says so wherever somebody decides about it, and proves nothing with
// them (#664). The change is wrong in every case, and the check that it brings says that it is right.
import { expect, it } from 'vitest'
import { SLUG } from '../helpers/flow.js'
import { built, type Files, LIES, pkg, WRONG } from './altered-fixture.js'

const NOT_THE_SAME = 'sensitivity not tried: the check is not the same as in the base'

it.concurrent.each<[string, Record<string, string>, Files, object, string]>([
  [
    'the script behind the check',
    { 'package.json': pkg('node --test titles.test.js') },
    { 'package.json': pkg(`printf '${LIES}'`) },
    {},
    'package.json: test runs something else (test)',
  ],
  [
    'a target of a build file',
    { Makefile: 'test:\n\tnode --test titles.test.js\n' },
    { Makefile: `test:\n\t@printf '${LIES}'\n` },
    {},
    'Makefile: test runs something else (test)',
  ],
  [
    'the script that the command names',
    { 'ci/verify.sh': 'node --test titles.test.js\n' },
    { 'ci/verify.sh': `printf '${LIES}'\n` },
    { checks: [{ name: 'proof', command: 'sh ci/verify.sh' }] },
    'ci/verify.sh: a check runs it (proof)',
  ],
  [
    'what only the project knows that decides',
    {
      'ci/verify.sh': '. ./rules/how.zz\n',
      'rules/how.zz': 'node --test titles.test.js\n',
    },
    { 'rules/how.zz': `printf '${LIES}'\n` },
    { checks: [{ name: 'proof', command: 'sh ci/verify.sh' }], 'check-files': 'rules/**' },
    'rules/how.zz: check-files names it (proof)',
  ],
])(
  'reports %s, and takes nothing as proof from it',
  async (_name, files, change, settings, line) => {
    const f = await built(files, { ...WRONG, ...change }, settings)
    const checked = await f.must('check', '--for', SLUG)
    expect(checked).toContain(`This change alters how it is checked:\n  ${line}\nCriteria:`)
    expect(checked).toContain(NOT_THE_SAME)
    expect(checked).not.toContain('without the change')
    const finish = await f.must('build', 'finish', SLUG)
    expect(finish).toContain(`This change alters how it is checked:\n  ${line}\n`)
    const { lastCheck } = JSON.parse(await f.must('build', 'finish', SLUG, '--json'))
    expect(lastCheck.altered).toHaveLength(1)
  },
)
