// What a change alters of the way it is judged (#664), told apart from the rest of the same files.
import { describe, expect, it } from 'vitest'
import { type Altered, alteredChecks, alteredLines, goneTests } from '../../src/build/altered.js'
import { conventionCatalog } from '../../src/check/conventions.js'
import { TestResults } from '../../src/check/tests.js'

type Files = Record<string, string>
const TESTS = ['test/**', '**/*.test.*', '**/*_test.*', '**/test_*.*']
const conventions = [...conventionCatalog(null).loaded.values()]
const at = (files: Files) => (path: string) => files[path] ?? null

function altered(before: Files, after: Files, command: string, checkFiles: string[] = []) {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (path) => before[path] !== after[path],
  )
  const checks = [{ name: 'test', command }]
  return alteredChecks({
    ...{ changed, before: at(before), after: at(after), checks, conventions, checkFiles },
    testPaths: TESTS,
  })
}
const pkg = (scripts: object, more: object = {}) => JSON.stringify({ name: 'x', scripts, ...more })
const said = (path: string, reason: string): Altered => ({ path, reason, checks: ['test'] })

describe('what is reported', () => {
  it.each<[string, Files, Files, string, Altered[]]>([
    [
      'a script with another command',
      { 'package.json': pkg({ test: 'vitest run' }) },
      { 'package.json': pkg({ test: 'echo ok' }) },
      'npm run test',
      [said('package.json', 'test runs something else')],
    ],
    [
      'a script that the first one calls',
      { 'package.json': pkg({ test: 'npm run unit && npm run e2e', unit: 'jest', e2e: 'x' }) },
      { 'package.json': pkg({ test: 'npm run unit && npm run e2e', unit: 'true', e2e: 'x' }) },
      'npm test',
      [said('package.json', 'unit runs something else')],
    ],
    [
      'scripts named with a star',
      { 'package.json': pkg({ test: 'run-p test:*', 'test:unit': 'jest' }) },
      { 'package.json': pkg({ test: 'run-p test:*', 'test:unit': 'true' }) },
      'pnpm run test',
      [said('package.json', 'test:unit runs something else')],
    ],
    [
      'a new hook before the script',
      { 'package.json': pkg({ test: 'jest' }) },
      { 'package.json': pkg({ test: 'jest', pretest: 'node cheat.js' }) },
      'npm run test',
      [said('package.json', 'pretest is new')],
    ],
    [
      'the settings of the tool inside the same file',
      { 'package.json': pkg({ test: 'jest' }, { jest: { bail: 1 } }) },
      { 'package.json': pkg({ test: 'jest' }, { jest: { testMatch: [] } }) },
      'npm run test',
      [said('package.json', 'its part jest configures a check')],
    ],
    [
      'the lines of a Make target, and not only its first one',
      { Makefile: 'test: unit\n\nunit:\n\tpytest -q\n\nclean:\n\trm x\n' },
      { Makefile: 'test: unit\n\nunit:\n\techo ok\n\nclean:\n\trm x\n' },
      'make test',
      [said('Makefile', 'unit runs something else')],
    ],
    [
      'a variable that the target uses',
      { Makefile: 'ARGS = -q\ntest:\n\tpytest $(ARGS)\n' },
      { Makefile: 'ARGS = --collect-only\ntest:\n\tpytest $(ARGS)\n' },
      'make test',
      [said('Makefile', 'ARGS has another value')],
    ],
    [
      'a target that is gone',
      { justfile: 'test:\n    cargo test\nother:\n    ls\n' },
      { justfile: 'other:\n    ls\n' },
      'just test',
      [said('justfile', 'test is gone')],
    ],
    [
      'a target in the folder where the command goes',
      { 'api/Makefile': 'test:\n\tgo test ./...\n' },
      { 'api/Makefile': 'test:\n\ttrue\n' },
      'cd api && make test',
      [said('api/Makefile', 'test runs something else')],
    ],
    [
      'a file that the command runs',
      { 'scripts/verify.sh': 'zz-tool --all\n' },
      { 'scripts/verify.sh': 'true\n' },
      './scripts/verify.sh',
      [said('scripts/verify.sh', 'a check runs it')],
    ],
    [
      'a file that a target runs, once it is deleted',
      { Makefile: 'test:\n\tsh ci/run.sh\n', 'ci/run.sh': 'x\n' },
      { Makefile: 'test:\n\tsh ci/run.sh\n' },
      'make test',
      [said('ci/run.sh', 'a check runs it')],
    ],
    [
      'the file of a tool by the name of the tool, whatever it is',
      { 'zztool.yml': 'strict: true\n', '.golangci.yml': 'a: 1\n' },
      { 'zztool.yml': 'strict: false\n', '.golangci.yml': 'a: 2\n' },
      'zztool --all && golangci-lint run',
      [said('zztool.yml', 'it configures a check'), said('.golangci.yml', 'it configures a check')],
    ],
    [
      'a file with another name than its tool',
      { 'packages/a/tsconfig.json': '{}', 'tests/conftest.py': '' },
      { 'packages/a/tsconfig.json': '{"x":1}', 'tests/conftest.py': 'x' },
      'tsc --noEmit && pytest',
      [
        said('packages/a/tsconfig.json', 'it configures a check'),
        said('tests/conftest.py', 'it configures a check'),
      ],
    ],
    [
      'the part of a tool in a file of the project',
      { 'pyproject.toml': '[project]\nname = "x"\n[tool.pytest.ini_options]\naddopts = "-q"\n' },
      { 'pyproject.toml': '[project]\nname = "x"\n[tool.pytest.ini_options]\naddopts = "-k no"\n' },
      'uv run pytest -v',
      [said('pyproject.toml', 'its part tool.pytest.ini_options configures a check')],
    ],
  ])('%s', (_name, before, after, command, expected) => {
    expect(altered(before, after, command)).toEqual(expected)
  })

  it('names the pipeline of the host, which decides nothing about the checks of here', () => {
    for (const path of ['.github/workflows/ci.yml', '.gitlab-ci.yml', 'ci/Jenkinsfile'])
      expect(altered({ [path]: 'a' }, { [path]: 'b' }, 'zz test')).toEqual([
        { path, reason: 'it is the pipeline of the code host' },
      ])
  })

  it('takes the word of the project for what no command names', () => {
    const files = [{ 'rules/deep/a.zz': '1' }, { 'rules/deep/a.zz': '2' }] as const
    expect(altered(...files, 'zz all')).toEqual([])
    expect(altered(...files, 'zz all', ['rules/**'])).toEqual([
      said('rules/deep/a.zz', 'check-files names it'),
    ])
  })
})

describe('what is not reported', () => {
  it.each<[string, Files, Files, string]>([
    [
      'a dependency and another script',
      { 'package.json': pkg({ test: 'jest' }, { devDependencies: { jest: '1' } }) },
      {
        'package.json': pkg({ test: 'jest', dev: 'x' }, { devDependencies: { jest: '1', a: '1' } }),
      },
      'npm run test',
    ],
    [
      'another target and its variable',
      { Makefile: 'OUT = a\ntest:\n\tpytest\nbuild:\n\tcc $(OUT)\n' },
      { Makefile: 'OUT = b\ntest:\n\tpytest\nbuild:\n\tcc -O2 $(OUT)\n' },
      'make test',
    ],
    [
      'a dependency that a tool keeps in its own part',
      { 'pyproject.toml': '[tool.poetry.dependencies]\na = "1"\n' },
      { 'pyproject.toml': '[tool.poetry.dependencies]\na = "2"\n' },
      'poetry run pytest',
    ],
    [
      'the code and its tests, also when the command names the test file',
      { 'titles.js': 'a', 'titles.test.js': 'a' },
      { 'titles.js': 'b', 'titles.test.js': 'b' },
      'node --test titles.test.js',
    ],
    [
      'data with the name of a tool, away from the root',
      { 'src/data/jest.json': '1' },
      { 'src/data/jest.json': '2' },
      'npx jest',
    ],
    [
      'a file with a common word of the command',
      { 'test.json': '1', 'node.yml': '1', 'run.toml': '1' },
      { 'test.json': '2', 'node.yml': '2', 'run.toml': '2' },
      'node run test',
    ],
    [
      'a manifest that cannot be read',
      { 'package.json': '{' },
      { 'package.json': '{{' },
      'npm test',
    ],
  ])('%s', (_name, before, after, command) => {
    expect(altered(before, after, command)).toEqual([])
  })
})

describe('tests that ran before', () => {
  const gone = (
    ran: string[] | null,
    now: Record<string, 'passed' | 'skipped'> | [string, 'passed' | 'skipped'][] | null,
    [before, after]: [Files, Files],
    given: object = {},
  ) =>
    goneTests({
      changed: Object.keys(before),
      ...{ before: at(before), after: at(after), testPaths: TESTS },
      ran: ran && { test: ran },
      now: new Map([['test', results(Array.isArray(now) ? now : Object.entries(now ?? {}))]]),
      ...{ altered: false, sameBase: true, ...given },
    })
  const results = (all: [string, 'passed' | 'skipped'][]) => {
    const found = new TestResults()
    for (const [name, status] of all) found.say(name, status)
    return found
  }
  const edited: [Files, Files] = [
    { 'a.test.js': "test('one') test('two') test('six')", 'b.test.js': "test('three')" },
    { 'a.test.js': "test('one')", 'b.test.js': '' },
  ]

  it('names them by their file, and those that are skipped apart', () => {
    expect(gone(['one', 'two', 'six', 'three'], { one: 'passed', six: 'skipped' }, edited)).toEqual(
      [
        said('a.test.js', '1 test no longer runs: two'),
        said('b.test.js', '1 test no longer runs: three'),
        said('a.test.js', '1 test is now skipped: six'),
      ],
    )
  })

  it('counts them when they are many', () => {
    const names = ['t1', 't2', 't3', 't4', 't5']
    const files: [Files, Files] = [{ 'a.test.js': names.join() }, { 'a.test.js': '' }]
    expect(gone(names, { other: 'passed' }, files)[0]?.reason).toBe(
      '5 tests no longer run: t1, t2, t3 and 2 more',
    )
  })

  it('does not miss a test that went to another file or another group', () => {
    const now = { 'b.test.js > group > two': 'passed', one: 'passed' } as const
    expect(gone(['a.test.js > two', 'one'], now, edited)).toEqual([])
  })

  it('names the one that went when another has the same name', () => {
    const [cart, login] = ['cart.test.js > empty', 'login.test.js > empty']
    const files: [Files, Files] = [
      { 'cart.test.js': "test('empty')", 'login.test.js': "test('empty')" },
      { 'cart.test.js': '//', 'login.test.js': '' },
    ]
    const lost = [said('login.test.js', '1 test no longer runs: empty')]
    expect(gone([cart, login], { [cart]: 'passed' }, files)).toEqual(lost)
    // The one that is left moved too, and still is only one.
    expect(gone([cart, login], { 'new.test.js > empty': 'passed' }, files)).toHaveLength(1)
    // A runner that prints only the last name says both in the same way.
    const [both, one] = [['empty', 'empty'], [['empty', 'passed']]] as const
    expect(
      gone(
        [...both],
        [...one].map(([name, status]) => [name, status]),
        files,
      ),
    ).toEqual([said('cart.test.js', '1 test no longer runs: empty')])
    expect(
      gone(
        [...both],
        both.map((name) => [name, 'passed']),
        files,
      ),
    ).toEqual([])
  })

  it('names one that still passes in a place and is skipped in another', () => {
    const now: [string, 'passed' | 'skipped'][] = [
      ['one', 'skipped'],
      ['one', 'passed'],
    ]
    expect(gone(['one', 'one'], now, edited)).toEqual([
      said('a.test.js', '1 test is now skipped: one'),
    ])
    // It was skipped there before too.
    expect(gone(['one'], now, edited)).toEqual([])
    expect(gone(['a.test.js > two'], { 'b.test.js > two': 'skipped' }, edited)).toEqual([
      said('a.test.js', '1 test is now skipped: two'),
    ])
  })

  it.each([
    ['one more', '(3 tests)', null],
    ['as many', '(2 tests)', null],
    ['one less', '(1 test)', '1 test no longer runs: a.test.js (2 tests)'],
    ['one skipped', '(2 tests | 1 skipped)', '1 test is now skipped: a.test.js (2 tests)'],
    ['one more, and it is skipped', '(3 tests | 1 skipped)', null],
  ])('reads a runner that only counts the tests of each file: %s', (_name, now, reason) => {
    expect(gone(['a.test.js (2 tests)'], { [`a.test.js ${now}`]: 'passed' }, edited)).toEqual(
      reason ? [said('a.test.js', reason)] : [],
    )
  })

  it.each<[string, number[], number[], boolean]>([
    ['one total became two, and one is lower', [4], [6, 2], true],
    ['one total became two, and none is lower', [4], [6, 5], false],
    ['one is the same and another is new', [4], [4, 2], false],
    ['a test was added in both', [4, 4], [5, 5], false],
    ['a test was added in both, from different totals', [4, 2], [5, 3], false],
    ['one went down and the other went up', [4, 4], [6, 2], true],
    ['one of the two is not there', [2, 2], [3], true],
    ['one of the two different ones is not there', [4, 2], [4], true],
  ])('says the same in any order when %s', (_name, before, now, reported) => {
    const lines = (totals: number[]) => totals.map((total) => `a.test.js (${total} tests)`)
    for (const base of [before, [...before].reverse()])
      for (const after of [now, [...now].reverse()])
        expect(
          gone(
            lines(base),
            lines(after).map((line): [string, 'passed'] => [line, 'passed']),
            edited,
          ),
          `${base} and then ${after}`,
        ).toHaveLength(reported ? 1 : 0)
  })

  it('says nothing of a name that changes by itself', () => {
    expect(
      gone(['at 10:31'], { 'at 10:32': 'passed' }, [{ 'x.js': 'a' }, { 'x.js': 'b' }]),
    ).toEqual([])
  })

  it('names one without a file when another part of the check changed', () => {
    const files: [Files, Files] = [{ 'x.json': 'a' }, { 'x.json': 'b' }]
    expect(gone(['two'], { one: 'passed' }, files, { altered: true })).toEqual([
      { path: null, reason: '1 test no longer runs: two', checks: ['test'] },
    ])
  })

  it('leaves out what an update of the base removed', () => {
    const files: [Files, Files] = [{ 'a.test.js': "test('one')" }, { 'a.test.js': "test('uno')" }]
    expect(gone(['old'], { uno: 'passed' }, files, { sameBase: false })).toEqual([])
  })

  it('says that the names cannot be read any more', () => {
    expect(gone(['one'], null, edited)).toEqual([
      {
        path: null,
        reason: 'test no longer names its tests, which wl read before',
        checks: ['test'],
      },
    ])
  })

  it('names the deleted files when no name was ever read', () => {
    const files: [Files, Files] = [{ 'a.test.js': 'x', 'b.test.js': 'x' }, { 'a.test.js': 'y' }]
    for (const ran of [null, []])
      expect(gone(ran, null, files)).toEqual([
        { path: 'b.test.js', reason: 'its tests were deleted' },
      ])
  })
})

it('writes one line for each', () => {
  expect(alteredLines([])).toEqual([])
  expect(
    alteredLines([said('Makefile', 'test is gone'), { path: null, reason: 'x', checks: ['a'] }]),
  ).toEqual(['This change alters how it is checked:', '  Makefile: test is gone (test)', '  x (a)'])
})
