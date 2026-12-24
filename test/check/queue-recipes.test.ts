// The recipes that read a board are tried against a command line that answers like the real one (#545).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { readQueue } from '../../src/factory/queue.js'
import { resolveBindings } from '../../src/integrations/bindings.js'
import { withValues } from '../../src/integrations/recipes.js'
import { runCommand } from '../../src/shared/process.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const REPOSITORY = 'https://github.com/example/fixture'
const issue = (number: number, labels: string[] = [], blockedBy: object[] = []) => ({
  ...{ number, title: `Task ${number}`, body: '', url: `${REPOSITORY}/issues/${number}` },
  createdAt: `2027-01-0${number}T08:00:00Z`,
  labels: labels.map((name) => ({ name })),
  blockedBy: { nodes: blockedBy },
})
const blocker = (number: number, state = 'OPEN', url = `${REPOSITORY}/issues/${number}`) => ({
  ...{ number, state, url },
})

/** A repository with a gh that prints one answer for each command and keeps what it was asked. */
function board(files: Record<string, string> = {}, answers: Record<string, unknown> = {}) {
  const [repo, store, bin] = [tempRepo({ 'README.md': '#\n', ...files }), tempDir(), tempDir()]
  const asked = join(bin, 'asked.json')
  writeFileSync(join(bin, 'answers.json'), JSON.stringify(answers))
  writeExecutable(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const { readFileSync, writeFileSync } = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'repo') { console.log('example/fixture'); process.exit(0) }
writeFileSync(${JSON.stringify(asked)}, JSON.stringify(args))
const answer = JSON.parse(readFileSync(${JSON.stringify(join(bin, 'answers.json'))}, 'utf8'))[args[0]]
console.log(answer ? JSON.stringify(answer) : '{"errors":[]}')
process.exit(answer ? 0 : 1)
`,
  )
  const env = {
    ...isolatedClientEnv(),
    WHOLELOOP_HOME: store,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
  }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return {
    wl,
    asked: (): string[] => JSON.parse(readFileSync(asked, 'utf8')),
    async apply(...args: string[]) {
      const applied = await wl('config', 'apply', ...args)
      expect(applied.code, applied.err).toBe(0)
      const source = resolveBindings(repo, store).find(({ point }) => point === 'tasks.queue')
      return () => readQueue(repo, env, source?.source ?? '')
    },
  }
}

const TURNS = {
  1: { priority: 'high', type: 'fix' },
  2: { type: 'feat', blockedBy: ['1', 'https://github.com/example/other/issues/7'] },
  3: { type: 'decision' },
}
const ISSUES = [
  issue(3, ['type: decision']),
  issue(
    2,
    ['Enhancement'],
    [
      blocker(1),
      blocker(5, 'CLOSED'),
      blocker(7, 'OPEN', 'https://github.com/example/other/issues/7'),
    ],
  ),
  issue(1, ['priority: High', 'bug']),
]
const read = (id: 1 | 2 | 3, turn: object = {}) => ({
  ...{ id: String(id), title: `Task ${id}`, body: '', url: `${REPOSITORY}/issues/${id}` },
  createdAt: `2027-01-0${id}T08:00:00.000Z`,
  blockedBy: [],
  ...TURNS[id],
  ...turn,
})

it('reads the open issues of a milestone, whatever its title has', async () => {
  const title = `It's "1.0" $(touch injected)`
  const f = board({}, { issue: ISSUES })
  const queue = await f.apply('github-milestone', '--value', `milestone=${title}`)
  expect(await queue()).toEqual([read(1), read(2), read(3)])
  const asked = f.asked()
  expect(asked[asked.indexOf('--milestone') + 1]).toBe(title)
})

it('reads a column of a project from the top, with its own priorities', async () => {
  const cards = [
    { priority: { name: 'Low' }, content: ISSUES[2] },
    { priority: { number: 2 }, content: ISSUES[1] },
    // A draft and a pull request are not issues, so the project gives them without fields.
    { priority: null, content: {} },
    { priority: null, content: ISSUES[0] },
  ].map(({ priority, content }) => ({
    priority,
    content:
      'labels' in (content ?? {})
        ? { ...content, labels: { nodes: (content as (typeof ISSUES)[0])?.labels } }
        : content,
  }))
  const page = (nodes: object[]) => ({
    data: { repositoryOwner: { projectV2: { items: { nodes } } } },
  })
  const f = board({}, { api: [page(cards.slice(0, 1)), page(cards.slice(1))] })
  const queue = await f.apply(
    ...(['github-column', '--value', 'owner=example', '--value', 'project=3'] as const),
    ...['--value', 'column=To do'],
  )
  expect(await queue()).toEqual([
    read(1, { position: 0, priority: 'Low' }),
    read(2, { position: 1, priority: 2 }),
    read(3, { position: 2 }),
  ])
  expect(f.asked()).toContain('filter=status:"To do" is:issue is:open repo:example/fixture')
})

it.each([
  ['github-milestone', 'milestone=1.0'],
  ['github-column', 'owner=example', 'project=3', 'column=Todo'],
])(
  '%s fails when the tracker does, and never reads it as an empty queue',
  async (name, ...values) => {
    const queue = await board().apply(name, ...values.flatMap((value) => ['--value', value]))
    await expect(queue()).rejects.toThrow('The bound task queue command failed')
  },
)

it('reads a list in a file for a person without a tracker', async () => {
  const list = `# Work

- [x] Trim titles
- [ ] Show the total: in the summary
  Type: feat
  Priority: high
  After: Trim titles, Export in the background

  ## Acceptance criteria
  - [ ] The summary has a total

- [ ] Export in the background

Later:
  - [ ] Not a task yet
* [ ] Añadir el título
* [ ] 標題
`
  const f = board({ 'docs/to do.md': list })
  const queue = await f.apply('markdown-list', '--value', 'file=docs/to do.md')
  const [total, background, ...others] = await queue()
  expect(total).toEqual({
    ...{ id: 'show-the-total-in-the-summary', title: 'Show the total: in the summary', url: '' },
    body: 'Type: feat\nPriority: high\nAfter: Trim titles, Export in the background\n\n## Acceptance criteria\n- [ ] The summary has a total',
    ...{ position: 0, priority: 'high', blockedBy: ['export-in-the-background'] },
  })
  expect(background).toMatchObject({ id: 'export-in-the-background', body: '', position: 1 })
  expect(others.map(({ id }) => id)).toEqual([
    'anadir-el-titulo',
    expect.stringMatching(/^task-[0-9a-f]{8}$/),
  ])
})

it('asks for each value of a recipe and proposes it with them', async () => {
  const f = board({ 'TODO.md': '- [ ] Trim titles\n' })
  const detected = await f.wl('config', 'detect')
  expect(detected.out).toContain(
    'wl config apply markdown-list --value file="<the path of the list in the repository>"',
  )
  const missing = await f.wl('config', 'apply', 'github-column', '--value', 'project=3')
  expect(missing).toMatchObject({ code: 3 })
  expect(missing.err).toContain(
    'needs owner, the account that has the project; column, the name of the column.',
  )
  for (const [name, value] of [
    ['github-column', 'colum=Todo'],
    ['github-issues', 'label=ready'],
  ])
    expect(await f.wl('config', 'apply', name ?? '', '--value', value ?? '')).toMatchObject({
      code: 2,
    })
  expect((await f.wl('config', 'show')).out).not.toContain('tasks.queue')
})

it('refuses a recipe whose values and sources do not agree', async () => {
  const recipe = (values: object, source: string) =>
    JSON.stringify({
      values,
      bindings: { 'tasks.queue': { channel: 'command', source } },
      detect: {},
    })
  const f = board({
    '.wholeloop/recipes/unused/recipe.json': recipe({ file: 'a list' }, 'cat list'),
    '.wholeloop/recipes/unnamed/recipe.json': recipe({}, 'cat {{file}}'),
  })
  for (const name of ['unused', 'unnamed'])
    expect(await f.wl('config', 'apply', name)).toMatchObject({ code: 3 })
})

it('gives a value to the shell as one word', async () => {
  const value = `a'b "c" $HOME \`d\``
  const source = withValues('printf %s {{text}}', { text: value })
  const result = await runCommand(source, { cwd: tempDir(), env: process.env, timeoutMs: 2000 })
  expect(result.output).toBe(value)
})
