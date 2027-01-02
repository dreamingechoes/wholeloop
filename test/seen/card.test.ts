// A command that moves a card can end well and change nothing. What was seen is what counts (#690).
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { differentNotices } from '../../src/seen/tasks.js'
import { saveIntake } from '../../src/state/intake.js'
import { cards, recorded, STATES } from '../factory/board-fixture.js'
import { isolatePath } from '../factory/fixture.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { controller } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'

type Fixture = Awaited<ReturnType<typeof recorded>>
/** A board whose cards can be read, with a policy that covers it. */
async function readable() {
  const f = await recorded()
  await f.wl('config', 'bind', 'tasks.item', 'command', f.board.item, '--user')
  await f.grant()
  f.take('titles')
  return { ...f, seen: () => f.run('titles')?.seen?.find(({ action }) => action === 'card') }
}
const told = (f: Fixture) => differentNotices(f.root, f.store).map(({ key, text }) => [key, text])

it('says that a card was seen where it was put, with one reading for each move', async () => {
  const f = await readable()
  for (const reads of [1, 1, 1]) {
    await f.move()
    expect(f.board.reads()).toBe(reads)
  }
  expect(f.seen()).toMatchObject({ result: 'seen', asked: 'In progress', where: 'in the tracker' })
  expect((await f.wl('log', 'titles')).out).toMatch(
    /Its card moved to In progress · Seen in the tracker$/m,
  )
  expect((await f.wl('factory', 'report')).out).toContain('  Seen afterwards: its card.')
  f.stop('titles')
  await f.move()
  await f.move()
  expect([f.board.reads(), f.seen()?.asked]).toEqual([2, 'Needs you'])
  expect(told(f)).toEqual([])
})

it('tells once of a card that did not move, and moves it no further until the person goes on', async () => {
  const f = await readable()
  f.board.put('7', '')
  f.board.set('deaf')
  await f.move()
  expect(f.seen()).toMatchObject({
    result: 'not known',
    reason: 'the tracker had not caught up: it is in no column',
  })
  expect(told(f)).toEqual([])
  f.board.put('7', 'Done')
  for (const _ of [1, 2, 3]) await f.move()
  expect(f.seen()).toMatchObject({ result: 'different', found: 'it is in Done' })
  expect(f.board.reads()).toBe(2)
  const [notice, ...others] = told(f)
  expect(others).toEqual([])
  expect(notice?.[1]).toBe(
    'titles: Its card was moved to In progress. Seen in the tracker: it is in Done.',
  )
  f.stop('titles')
  await f.move()
  expect(f.board.asked()).toEqual(['7|taken||In progress'])
  // The report says it before anything else of its tasks.
  const { out } = await f.wl('factory', 'report')
  expect(out.indexOf('Not as it was asked:')).toBeGreaterThan(-1)
  expect(out.indexOf('Not as it was asked:')).toBeLessThan(out.indexOf('- 7 Titles'))
  expect((await f.wl('log', 'titles')).out).toContain(
    'Its card was moved to In progress. Seen in the tracker: it is in Done.',
  )
  // The person looked at it, put it back and said that the factory goes on.
  f.board.set('deaf', false)
  f.board.put('7', 'In progress')
  saveIntake(f.store, f.root, { after: new Date().toISOString() })
  await f.move()
  expect(told(f)).toEqual([])
  expect(f.board.column('7')).toBe('Needs you')
})

it('believes a tracker that catches up a moment later', async () => {
  const f = await readable()
  f.board.put('7', '')
  f.board.set('deaf')
  await f.move()
  f.board.put('7', 'In progress')
  await f.move()
  await f.move()
  expect([f.seen()?.result, f.board.reads()]).toEqual(['seen', 2])
  expect(f.board.asked()).toHaveLength(1)
})

it.each([
  ['silent', 'not known', 'not seen', 'the task could not be read'],
  ['plain', 'not seen', 'not seen', 'the command that reads a task does not say where its card is'],
])('says why a card was not seen with a command that is %s', async (way, first, then, reason) => {
  const f = await readable()
  f.board.set(way)
  await f.move()
  expect(f.seen()).toMatchObject({ result: first, reason })
  await f.move()
  await f.move()
  expect(f.seen()).toMatchObject({ result: then, reason })
  expect(f.board.reads()).toBe(first === then ? 1 : 2)
  // Nobody knows that it is wrong, so the work goes on.
  f.stop('titles')
  await f.move()
  expect(f.board.column('7')).toBe('Needs you')
})

it('takes a task that is gone for a different one', async () => {
  const f = await readable()
  f.board.set('gone')
  await f.move()
  await f.move()
  expect(f.seen()).toMatchObject({ result: 'different', found: 'its task is not there' })
})

it('reads nothing with a command that the policy was not granted with', async () => {
  const f = await recorded()
  await f.grant()
  f.take('titles')
  await f.move()
  const seen = () => f.run('titles')?.seen?.[0]
  expect(seen()).toMatchObject({
    result: 'not seen',
    reason: 'nothing reads one task here (tasks.item)',
  })
  await f.wl('config', 'bind', 'tasks.item', 'command', f.board.item, '--user')
  f.stop('titles')
  await f.move()
  expect(seen()?.reason).toBe(
    'the policy was not granted with the command that reads a task (tasks.item)',
  )
  expect(f.board.reads()).toBe(0)
})

it('looks for a card whose answer was lost before it moves it again', async () => {
  const f = await readable()
  const state = { state: 'taken', name: 'In progress' }
  f.add('titles', { type: 'factory.moved', card: { ...state, outcome: 'attempted' } })
  f.board.put('7', 'In progress')
  await f.move()
  await f.move()
  expect(f.board.asked()).toEqual([])
  expect(f.run('titles')).toMatchObject({ card: { outcome: 'moved' } })
  expect([f.seen()?.result, f.board.reads()]).toEqual(['seen', 1])
  // One that is not there is moved, and looked at in the next pass, which reads it once too.
  f.stop('titles')
  f.add('titles', {
    type: 'factory.moved',
    card: { state: 'waiting', name: 'Needs you', outcome: 'attempted' },
  })
  await f.move()
  expect([f.board.asked().length, f.seen()?.result, f.board.reads()]).toEqual([1, 'not known', 2])
  await f.move()
  expect([f.seen()?.result, f.board.reads()]).toEqual(['seen', 3])
})

it('says nothing of what an earlier version did', async () => {
  const f = await readable()
  await f.wl('policy', 'revoke')
  f.add('titles', {
    type: 'factory.moved',
    card: { state: 'taken', name: 'In progress', outcome: 'moved' },
  })
  expect(f.run('titles')).not.toHaveProperty('seen')
  const { out } = await f.wl('factory', 'report')
  expect(out).toContain('Card: In progress.')
  expect(out).not.toMatch(/Seen|Not seen|Not known|Not as it was asked/)
  const report = JSON.parse((await f.wl('factory', 'report', '--json')).out)
  expect(report.items[0]).not.toHaveProperty('seen')
})

/** A factory with one task and a board, with real processes. */
async function working(points: string[]) {
  const f = watchFixture()
  isolatePath(f)
  const board = cards()
  await configureFactory(f, [QUEUE[0]])
  await f.scripted('config', 'set', 'queue-states', STATES, '--user')
  await f.scripted('config', 'bind', 'tasks.move', 'command', board.command, '--user')
  await f.scripted('config', 'bind', 'tasks.item', 'command', board.item, '--user')
  await f.scripted('policy', 'grant', '--without-walls', ...points, '--runs', '2', '--move')
  return { ...f, board }
}

it('does not move a card again when wl ended before it heard the answer', async () => {
  const f = await working(['--points', 'spec', '--until', 'planned'])
  f.board.set('cut')
  const args = ['factory', '--watch', '--client', 'opencode', '--json']
  expect((await once(controller(args, f.project, f.env), 'exit'))[1]).toBe('SIGKILL')
  expect(f.runFor('31').card).toMatchObject({ name: 'In progress', outcome: 'attempted' })
  const wait = () => undefined
  const { code, text } = await f.watch([wait, f.stop, f.stop], { args: ['--interval', '5'] })
  expect(code, text).toBe(0)
  // The next watch saw it where it was asked for, and only went on from there.
  const moves = f.board.asked()
  expect(moves[0]).toBe('31|taken||In progress')
  expect(moves.filter((move) => move.startsWith('31|taken'))).toHaveLength(1)
  expect(await f.scripted('log', f.runFor('31').slug)).toMatch(
    /moved to In progress · Seen in the tracker$/m,
  )
})

it('settles a message to the person that wl did not live to hear of', async () => {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [])
  const file = join(tempDir(), 'told')
  const tell = `echo told >> "${file}"; [ -e "${file}.cut" ] && { rm "${file}.cut"; kill -9 "$PPID"; }; true`
  writeFileSync(`${file}.cut`, '')
  await f.scripted('config', 'bind', 'notify.person', 'command', tell, '--user')
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec')
  f.parked(QUEUE[0], 'trim-titles')
  const args = ['factory', '--watch', '--client', 'opencode', '--json']
  expect((await once(controller(args, f.project, f.env), 'exit'))[1]).toBe('SIGKILL')
  const seen = () => f.runFor(String(QUEUE[0].number)).seen
  expect(seen()).toBeUndefined()
  await f.watch([() => undefined, f.stop])
  expect(seen()).toMatchObject([
    { action: 'notice', result: 'not known', reason: 'wl ended before its command did' },
  ])
  expect(readFileSync(file, 'utf8')).toBe('told\n')
})
