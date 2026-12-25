// Which files an attempt cannot change, from the words of a command (#605).
import { expect, it } from 'vitest'
import { changedFiles, measureFiles, openFiles, ranIn } from '../../src/goal/measure-files.js'
import type { GoalTerms } from '../../src/state/goals.js'
import { run, tempRepo } from '../helpers/temp.js'

it.each<[string, string[]]>([
  ['node scripts/weigh.mjs home.html', ['scripts/weigh.mjs']],
  ['./scripts/weigh.sh home.html', ['scripts/weigh.sh']],
  ['bash -e scripts/weigh.sh home.html | tail -1', ['scripts/weigh.sh', 'tail']],
  ['npx tsx scripts/weigh.ts', ['scripts/weigh.ts']],
  ['CI=1 node --import=./hook.mjs weigh.mjs', ['hook.mjs', 'weigh.mjs']],
  ['npx playwright test --config=weigh.config.ts', ['weigh.config.ts', 'playwright']],
  ['npm run build && node weigh.mjs', ['npm', 'weigh.mjs']],
  ['make weigh', ['Makefile']],
  ['wc -c home.html', ['wc']],
  ['cat ../elsewhere.txt', ['cat']],
])('%s runs %j', (command, files) => {
  expect(ranIn(command)).toEqual(files)
})

const terms = (source: string) =>
  ({
    measure: { metric: 'weight', target: 'at most 1', binding: { channel: 'command', source } },
    guardrails: [],
  }) as unknown as GoalTerms

const project = (scripts: Record<string, string>) =>
  tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts }),
    'scripts/weigh.mjs': 'import "./parts/sum.mjs"\n',
    'scripts/parts/sum.mjs': '',
    'home.html': '<p>',
  })

it('follows the scripts of package.json, and takes the files of goal-files', () => {
  const repo = project({ weigh: 'npm run -s measure', measure: 'node scripts/weigh.mjs home.html' })
  const files = measureFiles(repo, 'HEAD', terms('npm run weigh'), ['scripts/parts/**'])
  expect(files.map(({ path }) => path)).toEqual([
    'package.json (the script measure)',
    'package.json (the script weigh)',
    'scripts/parts/sum.mjs',
    'scripts/weigh.mjs',
  ])
  expect(openFiles(repo, 'HEAD', { ...terms('npm run weigh'), files })).toEqual(['home.html'])
})

it('notices a file that changed, one that is new and one that is gone', () => {
  const file = (path: string, id: string) => ({ path, id })
  expect(
    changedFiles(
      [file('a', '1'), file('b', '1'), file('c', '1')],
      [file('a', '1'), file('b', '2'), file('d', '1')],
    ),
  ).toEqual([file('b', '2'), file('c', 'removed'), file('d', '1')])
  expect(run(tempRepo(), 'git', ['status', '--short'])).toBe('')
})
