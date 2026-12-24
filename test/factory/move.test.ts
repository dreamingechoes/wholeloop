// The board of a team follows the work, and a card that somebody moved stays where they put it (#547).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { cardLine, moveCards } from '../../src/factory/move.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, writeUserConfig } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const STATES =
  'taken=In progress,waiting=Needs you,review=In review,done=Shipped,returned=To do again'

/** A board in a folder: each card is a file with its column, and `broken` makes every move fail. */
function cards() {
  const folder = tempDir()
  const file = (id: string) => join(folder, id)
  writeFileSync(
    file('move.sh'),
    `cd "${folder}" || exit 1
printf '%s|%s|%s|%s\\n' "$WHOLELOOP_TASK_ID" "$WHOLELOOP_TASK_STATE" "$WHOLELOOP_TASK_FROM" "$WHOLELOOP_TASK_TO" >> asked
[ -e broken ] && { echo 'the tracker is down' >&2; exit 1; }
now=$(cat "$WHOLELOOP_TASK_ID" 2>/dev/null)
[ "$now" = "$WHOLELOOP_TASK_FROM" ] || { printf 'it is in %s\\n' "$now"; exit 3; }
printf '%s' "$WHOLELOOP_TASK_TO" > "$WHOLELOOP_TASK_ID"
`,
  )
  let read = 0
  return {
    command: `sh ${file('move.sh')}`,
    put: (id: string, column: string) => writeFileSync(file(id), column),
    column: (id: string) => readFileSync(file(id), 'utf8'),
    broken: file('broken'),
    /** What it was asked since the last time. */
    asked() {
      const lines = existsSync(file('asked'))
        ? readFileSync(file('asked'), 'utf8').trim().split('\n')
        : []
      const fresh = lines.slice(read)
      read = lines.length
      return fresh
    },
  }
}

/** A repository with recorded runs and no client. */
async function recorded(settings: Record<string, string> = { 'queue-states': STATES }) {
  const [root, store, board] = [tempRepo(), tempDir(), cards()]
  writeUserConfig(store, settings)
  const io = memoryIo(root, { ...isolatedClientEnv(), WHOLELOOP_HOME: store })
  const notes: string[] = []
  const wl = async (...args: string[]) => {
    const own = memoryIo(root, io.env)
    const code = await run(args, own)
    return { code, out: [...own.stdout, ...own.stderr].join('\n') }
  }
  type Event = Parameters<typeof appendEvent>[3]
  const add = (slug: string, event: object) => appendEvent(store, slug, root, event as Event)
  return {
    ...{ add, board, notes, wl },
    take: (slug: string, more: object = {}) =>
      add(slug, {
        ...{ type: 'plan.started', slug, workType: 'fix' },
        tracker: { id: '7', title: 'Titles', body: '', url: '' },
        ...more,
      }),
    stop: (slug: string, reason = 'person') =>
      add(slug, { type: 'headless.stopped', stop: { reason, message: 'Why?', next: 'Say.' } }),
    move: (slug?: string) => moveCards({ root, store, io, notes }, slug),
    card: (slug: string) => findRun(store, root, slug)?.card,
    async grant(command = board.command) {
      await wl('config', 'bind', 'tasks.move', 'command', command, '--user')
      const granted = await wl('policy', 'grant', '--points', 'spec', '--move')
      expect(granted.code, granted.out).toBe(0)
      return granted.out
    },
  }
}

it('sends each state once, with the name of the team, until the task is merged', async () => {
  const f = await recorded()
  expect(await f.grant()).toContain(
    'Cards move to taken: In progress, waiting: Needs you, review: In review, done: Shipped, returned: To do again.',
  )
  const url = 'https://github.com/example/fixture/pull/1'
  const steps: [() => void, string[]][] = [
    [() => f.take('titles'), ['7|taken||In progress']],
    [() => f.add('titles', { type: 'headless.started', client: 'opencode', model: null }), []],
    [() => f.stop('titles'), ['7|waiting|In progress|Needs you']],
    [
      () => f.add('titles', { type: 'factory.answered', id: 'one', text: 'Trim them.' }),
      ['7|taken|Needs you|In progress'],
    ],
    [
      () => f.add('titles', { type: 'pr.opened', url, number: 1 }),
      ['7|review|In progress|In review'],
    ],
    [
      () =>
        f.add('titles', {
          type: 'pr.merged',
          url,
          number: 1,
          commit: 'a'.repeat(40),
          mergedAt: '2027-01-05T08:00:00Z',
        }),
      ['7|done|In review|Shipped'],
    ],
  ]
  for (const [happens, asked] of steps) {
    happens()
    await f.move()
    await f.move()
    expect(f.board.asked()).toEqual(asked)
  }
  expect(f.notes).toEqual([])
})

it('follows the run that took a dropped task again, from where the card is', async () => {
  const f = await recorded()
  await f.grant()
  f.take('titles')
  await f.move('titles')
  f.add('titles', { type: 'run.dropped', reason: 'Later.' })
  await f.move()
  f.take('titles-2', { requeuedFrom: { run: 'titles', slug: 'titles' } })
  await f.move()
  expect(f.board.asked()).toEqual([
    '7|taken||In progress',
    '7|returned|In progress|To do again',
    '7|taken|To do again|In progress',
  ])
})

it('moves nothing without the permission, a name or the command that was granted', async () => {
  const f = await recorded({ 'queue-states': 'review=In review' })
  const without = await f.wl('policy', 'grant', '--points', 'spec', '--move')
  expect(without).toMatchObject({ code: 3 })
  expect(without.out).toContain('wl config bind tasks.move command')
  f.take('titles')
  await f.wl('config', 'bind', 'tasks.move', 'command', f.board.command, '--user')
  await f.wl('policy', 'grant', '--points', 'spec')
  await f.move()
  await f.grant()
  // Taken has no name here.
  await f.move()
  expect(f.notes).toEqual([])
  f.add('titles', {
    type: 'pr.opened',
    url: 'https://github.com/example/fixture/pull/1',
    number: 1,
  })
  const other = `${f.board.command} --all`
  await f.wl('config', 'bind', 'tasks.move', 'command', other, '--user')
  await f.move()
  expect(f.board.asked()).toEqual([])
  expect(f.notes).toEqual([expect.stringContaining('tasks.move changed after the grant')])
  expect((await f.wl('policy', 'show')).out).toContain('Review it and grant the policy again.')
  await f.grant(other)
  await f.wl('config', 'set', 'queue-states', 'none', '--user')
  expect((await f.wl('policy', 'show')).out).toContain('No card moves: no state has a name.')
  await f.move()
  expect(f.board.asked()).toEqual([])
})

it('leaves a card that a person moved, and says so', async () => {
  const f = await recorded()
  await f.grant()
  f.take('titles')
  await f.move()
  f.board.put('7', 'Blocked')
  f.stop('titles')
  await f.move()
  await f.move()
  expect(f.board.asked()).toEqual(['7|taken||In progress', '7|waiting|In progress|Needs you'])
  expect(f.board.column('7')).toBe('Blocked')
  expect((await f.wl('factory', 'report')).out).toContain(
    'Card: somebody moved it, so wl leaves it there and does not move it to Needs you: it is in Blocked.',
  )
  expect((await f.wl('log', 'titles')).out).toContain('somebody moved it')
  // Back where wl left it, it follows the work again.
  f.board.put('7', 'In progress')
  f.add('titles', { type: 'run.dropped', reason: 'Later.' })
  await f.move()
  expect(f.board.column('7')).toBe('To do again')
})

it('tries a failed move again with the latest state alone', async () => {
  const f = await recorded()
  await f.grant()
  writeFileSync(f.board.broken, '')
  f.take('titles')
  await f.move()
  expect(f.notes).toEqual([
    'titles: its card did not move to In progress. The next pass tries again.',
  ])
  const line = 'Card: not in In progress yet: the tracker is down. The next pass tries again.'
  expect((await f.wl('factory', 'report')).out).toContain(line)
  rmSync(f.board.broken)
  f.stop('titles')
  await f.move()
  expect(f.board.asked()).toEqual(['7|taken||In progress', '7|waiting||Needs you'])
  expect(f.card('titles')).toEqual({ state: 'waiting', name: 'Needs you', outcome: 'moved' })
  expect(cardLine({ state: 'done', name: 'Shipped', outcome: 'moved' })).toBe('Card: Shipped.')
})

it('does not move what ended before the grant', async () => {
  const f = await recorded()
  f.take('titles')
  f.add('titles', { type: 'run.dropped', reason: 'Later.' })
  await new Promise((resolve) => setTimeout(resolve, 5))
  await f.grant()
  await f.move()
  expect(f.board.asked()).toEqual([])
})

it('keeps the board right through a watch and a run of the person', async () => {
  const f = watchFixture()
  isolatePath(f)
  const board = cards()
  await configureFactory(f, [
    { ...QUEUE[0], body: `Type: fix\n\nThis has a fixture question.\n\n${QUEUE[0].body}` },
    { ...QUEUE[1], assignees: ['ada'] } as (typeof QUEUE)[1],
  ])
  await f.scripted('config', 'set', 'queue-states', STATES, '--user')
  await f.scripted('config', 'bind', 'tasks.move', 'command', board.command, '--user')
  await f.scripted('policy', 'grant', '--points', 'spec', '--runs', '2', '--move')
  const before: string[][] = []
  const { code, text } = await f.watch(
    [
      async () => {
        before.push(board.asked())
        const { slug } = f.runFor('31')
        await f.command(['run', slug, '--client', 'opencode', '--reply', 'Yes.'])
        before.push(board.asked())
      },
      () => f.scripted('drop', f.runFor('31').slug, 'Not now.'),
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(code, text).toBe(0)
  expect(before).toEqual([
    ['31|taken||In progress', '31|waiting|In progress|Needs you'],
    ['31|review|Needs you|In review'],
  ])
  // The queue still has the dropped item, so the same pass takes it again.
  expect(board.asked()).toEqual([
    '31|returned|In review|To do again',
    '31|taken|To do again|In progress',
    '31|waiting|In progress|Needs you',
  ])
  expect(await f.scripted('factory', 'next')).toContain(
    '32  Normalize empty task titles: ada has it',
  )
  await f.scripted('config', 'set', 'queue-assigned', 'take', '--user')
  expect(await f.scripted('factory', 'next')).not.toContain('ada has it')
}, 40_000)
