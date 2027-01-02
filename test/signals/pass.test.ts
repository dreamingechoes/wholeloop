// The factory reads what the person granted, as it was then, and starts none of it.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { chooseItems } from '../../src/factory/choose.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { signalsPass } from '../../src/signals/pass.js'
import { saveFactory } from '../../src/state/factory.js'
import { reported, signalled } from './fixture.js'

const MINUTE = 60_000

async function granted() {
  const f = signalled('github', true)
  const readings = f.file('readings')
  writeFileSync(readings, '')
  await f.bind('app-errors', `echo read >> ${readings}; cat ${f.file('app-errors')}`)
  await f.set('signals.app-errors.when', 'people >= 5')
  await f.set('signals-action', 'create')
  await f.must('config', 'bind', 'tasks.queue', 'command', `cat ${f.file('queue')}`, '--user')
  await f.set('queue-authors', 'anyone')
  f.prints([], 'queue')
  const grant = () =>
    f.wl('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
  const pass = async () => {
    const notes: string[] = []
    const policy = storedPolicy(f.store, f.repo)
    if (!policy) throw new Error('no policy')
    saveFactory(f.store, f.repo, { phase: 'running', started: new Date().toISOString() })
    await signalsPass(f.place, policy, f.env, f.time.now, notes)
    return notes
  }
  const read = () => readFileSync(readings, 'utf8').split('\n').length - 1
  return { ...f, grant, pass, read }
}

it('reads the granted sources at their interval, and makes their tasks', async () => {
  const f = await granted()
  const { out } = await f.grant()
  expect(out).toContain(
    'Signals of app-errors: the factory reads them every 15 minutes and starts none.',
  )
  f.prints([reported('E-1')])
  const { code, err, out: report } = await f.wl('factory', '--json')
  expect(code, err + report).toBe(0)
  expect([f.read(), f.issues().length, f.runs()]).toEqual([1, 1, []])
  f.time.now += 14 * MINUTE
  expect(await f.pass()).toEqual([])
  expect(f.read()).toBe(1)
  f.time.now += MINUTE
  f.prints('broken')
  expect(await f.pass()).toEqual([
    expect.stringContaining('Signals of app-errors: It has to print'),
  ])
  expect(f.read()).toBe(2)
})

it('stops reading a source whose command or rules changed after the grant', async () => {
  const f = await granted()
  f.prints([reported('E-1')])
  await f.must('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
  await f.set('signals.app-errors.when', 'people >= 1')
  expect(await f.pass()).toEqual([
    'Signals of app-errors: Its command or its rules changed after the grant. Review them and grant a policy again.',
  ])
  expect((await f.wl('policy', 'show')).out).toContain('the factory does not read them')
  // A source that was bound later was never granted.
  await f.bind('other')
  expect(await f.pass()).toHaveLength(1)
  expect([f.read(), f.issues()]).toEqual([0, []])
  await f.grant()
  expect(await f.pass()).toContainEqual(expect.stringContaining('Signals of other: Its command'))
  expect([f.read(), f.issues().length]).toEqual([1, 1])
})

it('leaves the task of a signal in the queue for the person', async () => {
  const f = await granted()
  f.prints([
    reported('E-1'),
    reported('310', { url: 'https://github.com/example/fixture/issues/310' }),
  ])
  await f.must('config', 'bind', 'tasks.move', 'command', 'true', '--user')
  await f.set('queue-states', 'queued=Ready')
  await f.wl('signals')
  const [issue] = f.issues()
  const { free, left } = chooseItems({
    queue: [
      { id: '11', title: 'Fix', body: issue?.body ?? '', url: issue?.url ?? '' },
      // Its own text says nothing of a signal, and only the record knows.
      {
        ...{ id: '310', title: 'Export', body: 'Type: fix' },
        url: 'https://github.com/example/fixture/issues/310',
      },
      { id: '12', title: 'Other', body: 'Type: fix', url: '' },
    ],
    reading: { ...f.place, env: f.env, said: new Map() },
    notes: [],
  })
  expect(free.map(({ item }) => item.id)).toEqual(['12'])
  expect(left.map(({ reason }) => reason)).toEqual([
    'it comes from the signal E-1 of app-errors. Start it with wl signals start app-errors E-1',
    'it comes from the signal 310 of app-errors. Start it with wl signals start app-errors 310',
  ])
  // Its work is then on the task of the team.
  await f.must('signals', 'start', 'app-errors', '310')
  expect(f.runs()[0]).toMatchObject({
    signal: { source: 'app-errors', item: '310', task: true },
    tracker: { url: 'https://github.com/example/fixture/issues/310' },
  })
})

it('runs the source of the extending guide that reads a log file', async () => {
  const guide = readFileSync('docs/extending/errors-and-signals.md', 'utf8')
  const script = /```js\n(import [\s\S]+?)```/.exec(
    guide.slice(guide.indexOf('## Write a source of signals')),
  )?.[1]
  const f = signalled()
  writeFileSync(join(f.repo, 'job-failures.mjs'), script ?? '')
  f.env.JOB_LOG = f.file('job.log')
  writeFileSync(
    f.env.JOB_LOG,
    [
      '2027-01-11T02:00:04Z INFO started',
      '2027-01-11T02:00:11Z ERROR The file 1841 has no rows',
      '2027-01-12T02:00:09Z ERROR The file 1902 has no rows',
      '2027-01-12T02:01:00Z ERROR No space left',
    ].join('\n'),
  )
  await f.bind('nightly-import', 'node job-failures.mjs')
  await f.set('signals.nightly-import.when', 'count >= 2')
  const { code, json } = await f.wl('signals', '--json')
  expect(code).toBe(0)
  expect(json().sources[0]).toMatchObject({
    deserve: [
      { title: 'The file 1902 has no rows', count: 2, firstSeen: '2027-01-11T02:00:11.000Z' },
    ],
    others: [{ title: 'No space left', count: 1 }],
  })
})

it.each([
  ['app-errors=2', ['--kinds', 'docs'], 2, 'needs fix among the kinds of work'],
  ['other=2', [], 3, 'There is no source of signals named other'],
  ['app-errors', [], 2, 'The number for app-errors'],
  ['app-errors=0', [], 2, 'The number for app-errors'],
  ['app-errors=1,app-errors=2', [], 2, 'Name each source once'],
])('refuses a grant of %s with %j', async (signals, more, code, message) => {
  const f = await granted()
  const refused = await f.wl(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--signals',
    signals,
    ...more,
  )
  expect(refused).toMatchObject({ code, err: expect.stringContaining(message) })
})
