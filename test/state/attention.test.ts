// What waits for the person comes first in wl status, and nothing is said twice.
import { expect, it } from 'vitest'
import { lockRepositoryTask } from '../../src/state/store.js'
import {
  asked,
  committed,
  opened,
  QUESTION,
  recorded,
  started,
  stop,
  taken,
  turn,
} from '../log/log-fixture.js'

const status = async (f: ReturnType<typeof recorded>) => (await f.wl(['status'], { at: 125 })).out

function everything() {
  const f = recorded()
  f.add('asks', 0, taken('asks'), ...asked('asks'))
  f.add(
    'refused',
    10,
    taken('refused'),
    started,
    turn('plan', { tokens: null }),
    stop('refused', 'The client refused git push.', 'Look at it.'),
  )
  f.add('works', 20, taken('works'), started, {
    type: 'headless.turn-started',
    step: 'plan',
    reserved: { tokens: 1000, seconds: 60 },
  })
  f.add(
    'drafted',
    30,
    taken('drafted'),
    started,
    ...committed,
    opened,
    stop('endpoint', 'Reached draft.'),
  )
  f.add('by-hand', 50, { type: 'plan.started', slug: 'by-hand', idea: 'Trim names' })
  const release = lockRepositoryTask(f.store, f.repo, 'works')
  if (!release) throw new Error('The lock was taken.')
  return { f, release }
}

it('groups the work by need, with one line for each item', async () => {
  const { f, release } = everything()
  try {
    const out = await status(f)
    expect(out.split('\n')).toEqual([
      'Waiting for your answer or decision',
      `  asks     planning   ${QUESTION} Next: wl answer asks "<answer>" (for 2h 2m, 1m and 1.0k output tokens in 1 turn)`,
      '',
      'Stopped by a refusal, a limit or an error',
      '  refused  planning   The client refused git push. Next: Look at it. (for 1h 52m, 1m in 1 turn)',
      '',
      'Working now',
      '  works    planning   plan turn in progress (for 1h 43m)',
      '',
      'Ready for you to review',
      '  drafted  in review  https://github.com/example/fixture/pull/7, then wl release drafted once it is merged (for 1h 28m)',
      '',
      'Everything else',
      '  by-hand  planning   spec in progress (for 1h 15m)',
    ])
    const { runs } = JSON.parse((await f.wl(['status', '--json'], { at: 125 })).out)
    // The most recent change first, as before the groups.
    expect(runs.map(({ slug, group }: { slug: string; group: string }) => [slug, group])).toEqual([
      ['by-hand', 'other'],
      ['drafted', 'review'],
      ['works', 'working'],
      ['refused', 'stopped'],
      ['asks', 'waiting'],
    ])
    expect(runs[4]).toMatchObject({ since: '2026-12-01T10:03:00.000Z', spent: { tokens: 1000 } })
  } finally {
    release()
  }
})

it('shows a run whose controller is gone as stopped', async () => {
  const { f, release } = everything()
  release()
  expect(await status(f)).toMatch(
    /Stopped by(.|\n)+\n {2}works .+plan interrupted at (.|\n)+Ready for/,
  )
})

it('has no heading for work that needs nothing', async () => {
  const f = recorded()
  f.add('by-hand', 50, { type: 'plan.started', slug: 'by-hand' })
  expect(await status(f)).toBe('by-hand  planning  spec in progress (for 1h 15m)')
})

it('cuts a long question and names where to read it', async () => {
  const f = recorded()
  f.add(
    'asks',
    0,
    taken('asks'),
    ...asked('asks', `${'The spec is written. '.repeat(9)}\n- ${QUESTION}\nI wait.`),
  )
  const [, line] = (await status(f)).split('\n')
  expect(line).toMatch(
    /planning {2}Which text replaces an empty title\? In full: wl log asks\. Next: wl answer asks/,
  )
})

it.each<[string, Parameters<ReturnType<typeof recorded>['add']>[2][], string]>([
  [
    'an answer the watch has yet to use',
    [{ type: 'factory.answered', id: 'a', text: 'Untitled' }],
    'other',
  ],
  ['work the person went on with', committed.slice(0, 2), 'other'],
  ['a pull request the person opened', [...committed, opened], 'review'],
  ['a dropped run', [{ type: 'run.dropped', reason: 'Not needed.' }], 'other'],
  [
    'a stop of the factory once it was reviewed',
    [
      { type: 'policy.reviewed', review: { tree: 'b', findings: [], heard: 'yes' } },
      {
        type: 'factory.stopped',
        stop: { reason: 'refused', message: 'The branch changed.', next: 'Look at it.' },
      },
    ],
    'stopped',
  ],
  ['another stop', [started, stop('limit', 'The run token limit is spent.')], 'stopped'],
])('does not ask again after %s', async (_name, events, group) => {
  const f = recorded()
  f.add('asks', 0, taken('asks'), ...asked('asks'), ...events)
  expect(JSON.parse((await f.wl(['status', '--json'])).out).runs[0].group).toBe(group)
})
