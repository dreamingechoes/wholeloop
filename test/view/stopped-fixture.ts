// A change that stopped, in a real repository, with files that wl can compare (#687).
import { appendFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keepFailure } from '../../src/build/check-output.js'
import type { NewEvent } from '../../src/state/events.js'
import { registerRepo } from '../../src/state/store.js'
import type { ViewReport } from '../../src/view/report.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'
import { stop } from '../log/log-fixture.js'
import { type Change, recordChange, SLUG, terminal } from './proof-fixture.js'

export const FIRST = 'The first of two equal products stays, in its place'
export const SECOND = 'The list of an empty order is empty'
export const PLAN = `---
slug: ${SLUG}
---
# Count each product once

## Acceptance criteria
- [ ] ${FIRST} — checked by test "keeps the first"
- [ ] ${SECOND} — checked by command "node empty.js"
`
/** Nothing of this may reach a page. */
export const SECRET = 'heron-secret-4417'
const LONG = Array.from({ length: 90 }, (_, index) => `const old${index + 1} = ${index + 1}`)
export const OUTPUT = (folder: string) =>
  [
    '✔ an order without products',
    '✖ keeps the first',
    'AssertionError: expected 12, 14 and got 14',
    `    with the token ${SECRET}`,
    `    at test (${folder}/src/new.test.js:1:1)`,
    `    at total (${folder}/src/products.js:45:3)`,
  ].join('\n')

/** The main checkout has the first files, and the change is a tree that only Git has. */
export function stopping(): Change & { env: NodeJS.ProcessEnv } {
  const home = tempDir()
  const text = (lines: string[]) => `${lines.join('\n')}\n`
  const repo = tempRepo({
    'src/products.js': text(LONG),
    'src/other.js': 'module.exports = 1\n',
    'README.md': '# Orders\n',
  })
  const git = (...args: string[]) => sh(repo, 'git', args)
  const base = git('rev-parse', 'HEAD')
  const file = join(repo, 'src/products.js')
  writeFileSync(
    file,
    text(LONG.map((line, at) => (at > 20 && at < 70 ? `${line} + 0 // ${home}/${SECRET}` : line))),
  )
  writeFileSync(join(repo, 'src/new.test.js'), '// new\n')
  git('add', '-A')
  const tree = git('write-tree')
  git('reset', '--hard', '--quiet', 'HEAD')
  const store = tempDir()
  registerRepo(store, repo, null)
  return { repo, store, base, tree, commit: '', env: { HOME: home, ORDERS_TOKEN: SECRET } }
}

type Given = ReturnType<typeof stopping>
type Recorded = Extract<NewEvent, { type: 'check.recorded' }>

export const plan: NewEvent = { type: 'plan.started', slug: SLUG, idea: 'Count once' }
export const start = ({ base }: Given, limit = 3): NewEvent[] => [
  plan,
  { type: 'plan.approved', hash: 'spec', by: 'person' },
  { type: 'build.started', branch: `fix/${SLUG}`, base, limit },
]
export const attempt = (
  { tree }: Given,
  number: number,
  extra: Partial<Recorded> = {},
): NewEvent => ({
  ...{ type: 'check.recorded', attempt: number, passed: false, tree },
  checks: [{ name: 'test', passed: false }],
  criteria: [
    { text: FIRST, status: 'failed', evidence: 'test "keeps the first" failed in test' },
    { text: SECOND, status: 'not run', evidence: 'the checks failed first' },
  ],
  ...extra,
})
export const asks = (message: string) =>
  stop('person', message, `wl run ${SLUG} --reply "<answer>"`, 'build')

export const keep = ({ store, repo, tree, env }: Given, number: number, run: string) =>
  keepFailure(store, run, {
    ...{ attempt: number, tree, env },
    checks: [
      {
        ...{ name: 'test', command: 'npm test', exitCode: 1, durationMs: 1, timedOut: false },
        ...{ summary: [], location: 'package.json', output: OUTPUT(repo) },
      } as never,
    ],
  })

export const recordStop = (given: Given, events: readonly NewEvent[]) =>
  recordChange(given, events, PLAN)

export async function askOf(given: Given) {
  const { code, out } = await terminal(given)(['view', '--json'], given.env)
  if (code !== 0) throw new Error(out)
  const { work } = JSON.parse(out) as ViewReport
  const [item] = work
  if (!item?.ask) throw new Error('It asks nothing.')
  return item.ask
}

/** Its store loses what Git had of it, as after a cleaning of the repository. */
export const forget = ({ repo }: Given) => {
  sh(repo, 'git', ['prune', '--expire', 'now'])
}
export const breakRecord = ({ store }: Given, run: string) =>
  appendFileSync(join(store, 'runs', run, 'events.jsonl'), '{broken\n')
export const removeOutput = ({ store }: Given, run: string) =>
  rmSync(join(store, 'runs', run, 'check-failure.json'))
