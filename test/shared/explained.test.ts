// The gate says when what a file offers is not explained or not needed (#718).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { mapProblems } from '../../scripts/code-map.mjs'
import { explainedProblems, exportsOf, repeatsName } from '../../scripts/explained.mjs'
import { tempDir } from '../helpers/temp.js'

function project(files: Record<string, string>) {
  const root = tempDir()
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), `${text}\n`)
  }
  return root
}

test('the source says what it promises, and its map is true', () => {
  expect(explainedProblems('.')).toEqual([])
  expect(mapProblems('.')).toEqual([])
})

describe('an export', () => {
  const said = '/** Refuses a plan that nobody approved. */'
  const user = (names: string, from = '../src/a.js') => `import { ${names} } from '${from}'`
  const uncommented = (name: string, line = 1) =>
    `src/a.ts:${line} ${name} has no comment that an editor can show.`
  const unused = (file: string, name: string) =>
    `${file}:1 ${name} is exported, and no other file uses it.`
  test.each<[string, Record<string, string>, string[]]>([
    [
      'with its comment',
      { 'src/a.ts': `${said}\nexport function one() {}`, 'test/a.test.ts': user('one') },
      [],
    ],
    [
      'without one, in each shape of a function',
      {
        'src/a.ts': [
          'export function one() {}',
          'export async function two() {}',
          'export const three = (value: string) => value',
          'export const four = async <T>(value: T): Promise<T> => value',
          'export class Five {}',
        ].join('\n'),
        'test/a.test.ts': user('one, two, three, four, Five'),
      },
      [
        uncommented('one'),
        uncommented('two', 2),
        uncommented('three', 3),
        uncommented('four', 4),
        uncommented('Five', 5),
      ],
    ],
    [
      'with a comment that no editor shows',
      {
        'src/a.ts': '// Refuses a plan that nobody approved.\nexport function one() {}',
        'test/a.test.ts': user('one'),
      },
      [uncommented('one', 2)],
    ],
    [
      'with a comment that only repeats its name',
      {
        'src/a.ts': '/** Reads the plan. */\nexport function readPlan() {}',
        'test/a.test.ts': user('readPlan'),
      },
      ['src/a.ts:2 readPlan has a comment that only repeats its name.'],
    ],
    [
      'with a comment that needs the one of another',
      {
        'src/a.ts':
          '/** The same for a goal that nobody measured. */\nexport function readGoal() {}',
        'test/a.test.ts': user('readGoal'),
      },
      ['src/a.ts:2 readGoal has a comment that needs the one of another function.'],
    ],
    [
      'that is a value or a type, which can speak for itself',
      {
        'src/a.ts': 'export const LIMIT = 3\nexport interface Plan {}',
        'test/a.test.ts': `${user('LIMIT')}\nimport type { Plan } from '../src/a.js'`,
      },
      [],
    ],
    [
      'that nobody uses outside its file',
      { 'src/a.ts': 'export const LIMIT = 3\nconst twice = LIMIT * 2' },
      [unused('src/a.ts', 'LIMIT')],
    ],
    [
      'with the same name as one of another file',
      {
        'src/a.ts': 'export const LIMIT = 3',
        'src/b.ts': 'export const LIMIT = 4',
        'test/a.test.ts': user('LIMIT'),
      },
      [unused('src/b.ts', 'LIMIT')],
    ],
    [
      'that is used through all of its file',
      {
        'src/a.ts': 'export const LIMIT = 3',
        'src/b.ts': 'export const OTHER = 4',
        'test/a.test.ts': "import * as a from '../src/a.js'\na.LIMIT",
        'test/b.test.ts': "const { OTHER } = await import('../src/b.js')",
      },
      [],
    ],
    [
      'of a contract, which other programs read',
      { 'src/contracts/plan.ts': 'export const planReport = { version: 1 }' },
      [],
    ],
  ])('%s', (_name, files, expected) => {
    const found = explainedProblems(project(files))
    expect(found.map((problem) => problem.split('\n')[0])).toEqual(expected)
    for (const problem of found) expect(problem).toContain('\nNext: ')
  })

  test('is found with the comment that belongs to it', () => {
    const text = `/** Of the first. */
export const first = 1
const between = 2
export type Second = string
/**
 * In two
 * lines.
 */
export const third = (value: string) => value`
    expect(exportsOf(text)).toEqual([
      { kind: 'const', name: 'first', line: 2, comment: 'Of the first.' },
      { kind: 'type', name: 'Second', line: 4, comment: null },
      { kind: 'function', name: 'third', line: 9, comment: 'In two lines.' },
    ])
  })
})

test.each([
  ['readRun', 'Reads the run.', true],
  ['readRun', 'Gets a run and returns it.', true],
  ['createPull', 'Creates pulls.', true],
  ['isReady', 'Whether it is ready.', true],
  ['readRun', 'Reads the run, or null when its folder is gone.', false],
  ['isReady', 'Whether its checks passed on the last commit.', false],
])('%s with "%s"', (name, comment, repeats) => {
  expect(repeatsName(name, comment)).toBe(repeats)
})

describe('the map of the code', () => {
  const map = (...links: string[]) => ({ 'docs/contributing/code.md': links.join('\n') })
  const merge = 'export function merge(host) {\n  host.mergeChange({})\n}'
  test.each<[string, Record<string, string>, string[]]>([
    [
      'has a function in its file, and its tests',
      {
        ...map('[`merge`](../../src/merge.ts), [merge](../../test/merge.test.ts)'),
        'src/merge.ts': merge,
        'test/merge.test.ts': '',
      },
      [],
    ],
    [
      'names a file that is gone',
      map('[merge](../../test/merge.test.ts)'),
      ['docs/contributing/code.md names test/merge.test.ts, which is not there.'],
    ],
    [
      'names a function that has moved',
      { ...map('[`merge`](../../src/merge.ts)'), 'src/merge.ts': 'const merged = 1' },
      ['docs/contributing/code.md says that merge is in src/merge.ts, and it is not.'],
    ],
    [
      'lacks what writes on the code host',
      {
        ...map('Nothing yet.'),
        'src/merge.ts': merge,
        'src/push.ts': "git(root, ['push', branch])",
        'src/plan.ts': 'hostFor(root, env).plan.createIssue(text)',
        'src/read.ts': 'host.view(url)',
        'src/tour/run.ts': "git('push')\nhost.create({})",
      },
      ['merge', 'plan', 'push'].map(
        (name) =>
          `src/${name}.ts writes on the code host, and docs/contributing/code.md does not have it.`,
      ),
    ],
  ])('%s', (_name, files, expected) => {
    const found = mapProblems(project(files))
    expect(found.map((problem) => problem.split('\n')[0])).toEqual(expected)
    for (const problem of found) expect(problem).toContain('\nNext: ')
  })
})
