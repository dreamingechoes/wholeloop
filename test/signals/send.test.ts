// One task for each failure, where the team has its tasks, whatever happens while it is sent.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { DAY, reported, signalled } from './fixture.js'

async function ready(host?: 'github' | 'gitlab', action = 'create') {
  const f = signalled(host)
  await f.bind()
  await f.set('signals.app-errors.when', 'people >= 5')
  await f.set('signals-action', action)
  return f
}

it.each(['github', 'gitlab'] as const)('creates one task for each failure on %s', async (host) => {
  const f = await ready(host)
  f.prints([reported('E-412', { details: 'reader@example.com' }), reported('E-415', { people: 1 })])
  const first = await f.wl('signals')
  expect(first.code, first.out + first.err).toBe(0)
  const [issue, ...others] = f.issues()
  expect(others).toEqual([])
  expect(issue).toMatchObject({ title: 'Fix "Failure E-412"' })
  expect(issue?.body).toContain('Type: fix\nSignal: app-errors/E-412')
  expect(issue?.body).not.toContain('reader@example.com')
  expect(first.out).toContain(`Created the task of E-412 of app-errors: ${issue?.url}`)
  // Its numbers grow with each reading, and the task is still the same.
  f.prints([reported('E-412', { count: 90 })])
  f.time.now += DAY
  const second = await f.wl('signals')
  expect(second.out).toContain(`already a task: ${issue?.url}`)
  expect(f.issues()).toHaveLength(1)
  // The details leave only when the person says so.
  await f.set('signals-details', 'on')
  f.env.PLAN_HOST_VISIBILITY = 'PUBLIC'
  f.prints([reported('E-500', { details: 'line of the trace' })])
  expect((await f.wl('signals')).out).toContain('app-errors: The project is public')
  expect(f.issues()[1]?.body).toContain('| line of the trace')
})

it.each([
  ['before', 'github'],
  ['after', 'github'],
  ['after', 'gitlab'],
] as const)('makes one task when the host fails %s creating it on %s', async (when, host) => {
  const f = await ready(host)
  f.prints([reported('E-412')])
  f.fail(when)
  const failed = await f.wl('signals')
  expect(failed.out).toContain('could not create the task')
  expect(failed.out).toContain('its task could not be confirmed')
  expect(f.issues()).toHaveLength(when === 'after' ? 1 : 0)
  // It is looked for first, also when the limit of the day is spent.
  await f.set('signals.app-errors.per-day', '1')
  f.time.now += 60_000
  const second = await f.wl('signals')
  expect(second.out).toContain('Created the task of E-412')
  expect(f.issues()).toHaveLength(1)
  expect(f.record()?.tasks).toMatchObject([{ id: 'E-412', state: 'done', url: f.issues()[0]?.url }])
})

it('never makes more than the limit of a day, also with two passes at once', async () => {
  const f = await ready('github')
  await f.set('signals.app-errors.per-day', '2')
  f.prints([5, 9, 7, 8].map((people) => reported(`E-${people}`, { people })))
  const both = await Promise.all([f.wl('signals'), f.wl('signals')])
  expect(both.map(({ code }) => code)).toEqual([0, 0])
  // The ones that reach most people go first.
  expect(f.issues().map(({ title }) => title)).toEqual(['Fix "Failure E-9"', 'Fix "Failure E-8"'])
  expect(both.map(({ out }) => out).join('\n')).toMatch(/waits, because per-day is 2/)
  await f.wl('signals')
  expect(f.issues()).toHaveLength(2)
  f.time.now += DAY
  await f.wl('signals')
  expect(f.issues()).toHaveLength(4)
})

it('makes a new task that names the earlier one when a failure comes back', async () => {
  const f = await ready('github')
  f.prints([reported('E-412')])
  await f.wl('signals')
  const [issue] = f.issues()
  const { add } = f.started('fix-price', {
    tracker: { id: '11', title: 'Fix', body: '', url: issue?.url },
  })
  const url = 'https://github.com/example/fixture/pull/7'
  add({
    ...{ type: 'pr.merged', url, number: 7, commit: 'a'.repeat(40) },
    mergedAt: new Date(f.time.now).toISOString(),
  })
  f.time.now += 2 * DAY
  f.prints([])
  await f.wl('signals')
  f.time.now += 9 * DAY
  f.prints([reported('E-412', { lastSeen: new Date(f.time.now).toISOString() })])
  await f.wl('signals')
  const [, again, ...rest] = f.issues()
  expect(rest).toEqual([])
  expect(again?.body).toContain('`fix-price` corrected it before')
  await f.wl('signals')
  expect(f.issues()).toHaveLength(2)
})

it('lists by default, and prepares a task that the person sends after they saw it', async () => {
  const f = await ready('github', 'propose')
  f.prints([reported('E-412')])
  const listed = await f.wl('signals')
  expect(listed.out).toContain('Next: wl signals send app-errors E-412 shows the task')
  expect(f.issues()).toEqual([])
  const send = (...more: string[]) => f.wl('signals', 'send', 'app-errors', 'E-412', ...more)
  // Nobody has seen it yet.
  expect((await send('--create')).code).toBe(3)
  f.env.PLAN_HOST_VISIBILITY = 'PUBLIC'
  const shown = await send()
  expect(shown.code).toBe(0)
  expect(shown.out).toContain('The project is public: anyone can read what this task says.')
  expect(shown.out).toContain('To send to https://github.com/example/fixture')
  // The numbers changed since, so it is another text.
  f.prints([reported('E-412', { count: 39 })])
  await f.wl('signals')
  const changed = await send('--create')
  expect([changed.code, f.issues()]).toEqual([3, []])
  expect(changed.out).toContain('Nothing was sent')
  const sent = await send('--create')
  expect(sent.out).toBe(`Created the task of E-412 of app-errors: ${f.issues()[0]?.url}`)
  expect((await send()).err).toContain('E-412 is already a task')
})

it('sends through the command of the team, with a key that is always the same', async () => {
  const f = await ready()
  const made = f.file('made')
  await f.must(
    ...['config', 'bind', 'tasks.track', 'command'],
    `printf '%s\\n' "$WHOLELOOP_TASK_KEY" >> ${made}; cat "$WHOLELOOP_TASK_FILE" > ${made}.md; cat ${f.file('answer')}`,
    '--user',
  )
  writeFileSync(f.file('answer'), 'no link\n')
  f.prints([reported('E-412')])
  expect((await f.wl('signals')).out).toContain('did not print a link as its last line')
  writeFileSync(f.file('answer'), 'done\nhttps://tasks.example.com/7\n')
  expect((await f.wl('signals')).out).toContain('Created the task of E-412 of app-errors')
  expect(readFileSync(made, 'utf8')).toBe('signal:app-errors:E-412\n'.repeat(2))
  expect(readFileSync(`${made}.md`, 'utf8')).toMatch(/^# Fix "Failure E-412"\n\n## What happens/)
})

it('keeps the signals here when there is no tracker', async () => {
  const f = await ready()
  f.prints([reported('E-412')])
  const { code, out } = await f.wl('signals')
  expect(code).toBe(0)
  expect(out).toContain(
    'app-errors: This repository has no code host and no tasks.track command. Its signals stay in wl signals.',
  )
  expect(f.record()?.tasks).toEqual([])
  expect((await f.wl('signals', 'send', 'app-errors', 'E-412')).err).toContain(
    'start it here with wl signals start app-errors E-412.',
  )
  expect((await f.wl('signals', 'start', 'app-errors', 'E-412')).code).toBe(0)
})

it('puts a task that exists into the queue, and never copies it', async () => {
  const f = await ready('github')
  const url = 'https://github.com/example/fixture/issues/310'
  f.prints([reported('310', { url }), reported('E-7', { task: 'TASK-7', people: 6 })])
  const plain = await f.wl('signals')
  expect(plain.out).toContain('bind tasks.move and name the state')
  const moves = f.file('moves')
  await f.must(
    ...['config', 'bind', 'tasks.move', 'command'],
    `echo "$WHOLELOOP_TASK_ID $WHOLELOOP_TASK_STATE $WHOLELOOP_TASK_TO" >> ${moves}`,
    '--user',
  )
  await f.set('queue-states', 'queued=Ready,taken=Doing')
  const { out } = await f.wl('signals')
  expect(out).toContain(`Put the task of 310 of app-errors in the queue: ${url}`)
  await f.wl('signals')
  expect(readFileSync(moves, 'utf8')).toBe('310 queued Ready\nTASK-7 queued Ready\n')
  expect(f.issues()).toEqual([])
})
