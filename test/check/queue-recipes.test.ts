// The recipes that read a board are tried against a command line that answers like the real one (#545).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import type { Queued } from '../../src/factory/order.js'
import { readQueue } from '../../src/factory/queue.js'
import { parseItem } from '../../src/factory/task-now.js'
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
  assignees: number === 1 ? [{ login: 'ada' }] : [],
  // Whoever closed their account has no name.
  author: number === 3 ? null : { login: 'grace' },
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
    /** One task, as the recipe that was applied reads it. */
    async one(id: string) {
      const source = resolveBindings(repo, store).find(({ point }) => point === 'tasks.item')
      const { exitCode, stdout } = await runCommand(source?.source ?? '', {
        ...{ cwd: repo, timeoutMs: 120_000, captureStdout: true },
        env: { ...env, WHOLELOOP_TASK_ID: id, WHOLELOOP_TASK_URL: '' },
      })
      return exitCode === 0 ? parseItem(stdout ?? '', { id, url: '' }) : null
    },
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
  assignees: id === 1 ? ['ada'] : [],
  ...(id === 3 ? {} : { author: 'grace' }),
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
        ? {
            ...content,
            labels: { nodes: (content as (typeof ISSUES)[0])?.labels },
            assignees: { nodes: (content as (typeof ISSUES)[0])?.assignees },
          }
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
  const result = await runCommand(source, { cwd: tempDir(), env: process.env, timeoutMs: 120_000 })
  expect(result.output).toBe(value)
})

/** The move of a recipe, with what it printed and what it asked the tracker to change. */
async function moved(
  recipe: readonly string[],
  answers: Record<string, unknown>,
  card: { from?: string; to?: string } = {},
) {
  const [root, store, bin] = [tempRepo({ 'README.md': '#\n' }), tempDir(), tempDir()]
  const log = join(bin, 'log')
  writeFileSync(log, '')
  writeExecutable(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'repo') { console.log('example/fixture'); process.exit(0) }
if (args[1] === 'edit' || args.some((arg) => arg.includes('mutation'))) {
  appendFileSync(${JSON.stringify(log)}, JSON.stringify(args.filter((arg) => !arg.includes('mutation'))))
  process.exit(0)
}
const answer = ${JSON.stringify(answers)}[args[0]]
console.log(typeof answer === 'string' ? answer : JSON.stringify(answer))
`,
  )
  const env = {
    ...{ ...isolatedClientEnv(), WHOLELOOP_HOME: store },
    PATH: `${bin}${delimiter}${process.env.PATH}`,
  }
  const io = memoryIo(root, env)
  expect(await run(['config', 'apply', ...recipe], io), io.stderr.join('\n')).toBe(0)
  const source = resolveBindings(root, store).find(({ point }) => point === 'tasks.move')?.source
  const { exitCode, output } = await runCommand(source ?? '', {
    ...{ cwd: root, timeoutMs: 120_000 },
    env: {
      ...env,
      ...{ WHOLELOOP_TASK_ID: '7', WHOLELOOP_TASK_STATE: 'review' },
      WHOLELOOP_TASK_FROM: card.from ?? '',
      WHOLELOOP_TASK_TO: card.to ?? 'In review',
    },
  })
  return { exitCode, said: output.trim(), changed: readFileSync(log, 'utf8') }
}

const LABELS = ['github-issues'] as const
it.each([
  ['adds the first one', 'bug', {}, 0, ['--add-label', 'In review']],
  [
    'changes the one that wl gave',
    'bug\nIn progress',
    { from: 'In progress' },
    0,
    ['--add-label', 'In review', '--remove-label', 'In progress'],
  ],
  ['has it already', 'in review', { from: 'In progress' }, 0, null],
  ['was changed by a person', 'Blocked', { from: 'In progress' }, 3, null],
] as const)('moves a card by its labels: %s', async (_name, issue, card, exitCode, change) => {
  const result = await moved(LABELS, { issue }, card)
  expect(result.exitCode, result.said).toBe(exitCode)
  expect(result.changed).toBe(change ? JSON.stringify(['issue', 'edit', '7', ...change]) : '')
})

const PROJECT = [
  ...['github-column', '--value', 'owner=Example', '--value', 'project=3'],
  ...['--value', 'column=To do'],
]
const project = (column: string | null, number = 3) => ({
  data: {
    repository: {
      issue: {
        projectItems: {
          nodes: [
            {
              id: 'card',
              fieldValueByName: column && { name: column },
              project: {
                ...{ id: 'board', number, owner: { login: 'example' } },
                field: { id: 'status', options: [{ id: 'ready', name: 'In review' }] },
              },
            },
          ],
        },
      },
    },
  },
})
it.each([
  ['from the column of the queue', project('To do'), {}, 0, '', true],
  ['from where wl left it', project('In progress'), { from: 'In progress' }, 0, '', true],
  ['not when it is there', project('In review'), { from: 'In progress' }, 0, '', false],
  ['not when a person moved it', project('Blocked'), {}, 3, 'it is in Blocked', false],
  ['not when a person took it out', project('To do', 4), {}, 3, 'it is not in the project', false],
  [
    'not to a column that is not there',
    project('To do'),
    { to: 'Shipped' },
    1,
    'the project has no column Shipped',
    false,
  ],
] as const)('moves a card of a project %s', async (_name, api, card, exitCode, said, changes) => {
  const result = await moved(PROJECT, { api }, card)
  expect(result).toMatchObject({ exitCode, said })
  expect(result.changed).toBe(
    changes
      ? JSON.stringify([
          ...['api', 'graphql', '-f', 'project=board', '-f', 'item=card', '-f', 'field=status'],
          ...['-f', 'option=ready', '-f'],
        ])
      : '',
  )
})

it('reads one task with every recipe of GitHub and of a list, also when it is closed', async () => {
  const one = { ...issue(1), state: 'CLOSED' }
  for (const [name, ...values] of [
    ['github-issues'],
    ['github-milestone', 'milestone=1.0'],
    ['github-column', 'owner=example', 'project=3', 'column=Todo'],
  ] as const) {
    const f = board({}, { issue: one })
    await f.apply(name, ...values.flatMap((value) => ['--value', value]))
    expect(await f.one('1'), name).toMatchObject({
      ...{
        state: 'closed',
        item: { id: '1', title: 'Task 1', assignees: ['ada'], author: 'grace' },
      },
    })
    expect(f.asked().slice(0, 3), name).toEqual(['issue', 'view', '1'])
    // It says where the card is, in a column of a project or in the labels that stand for one.
    expect(f.asked().at(-1), name).toContain(
      name === 'github-column' ? 'projectItems[].status.name' : 'labels[].name',
    )
  }
  const list =
    '- [x] Trim titles\n\n  ## Acceptance criteria\n  - [ ] It is trimmed\n- [ ] Export\n'
  const f = board({ 'TODO.md': list })
  const queue = await f.apply('markdown-list', '--value', 'file=TODO.md')
  expect(await f.one('trim-titles')).toEqual({
    state: 'closed',
    item: {
      ...{ id: 'trim-titles', title: 'Trim titles', url: '' },
      body: '## Acceptance criteria\n- [ ] It is trimmed',
    },
  })
  // The text is the one that the queue gives, because both are compared.
  const [waiting] = await queue()
  const { position: _position, blockedBy: _blockedBy, ...text } = waiting as Queued
  expect((await f.one('export'))?.item).toEqual(text)
  expect(await f.one('another')).toBeNull()
})
