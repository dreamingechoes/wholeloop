// The factory starts the corrections that the person granted, and never past a draft (#552).
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { failure, HOURS, source, spec } from './signals-fixture.js'

const [firstTask] = QUEUE

it.concurrent('starts nothing that the policy does not name', async () => {
  const f = await source()
  await configureFactory(f, [firstTask])
  await f.scripted(...spec)
  const { report } = await f.factory()
  expect(report.items.map(({ id }: { id: string }) => id)).toEqual(['31'])
  expect(f.taken()).toEqual([])
})

it.concurrent('keeps the weekly number in parallel, after a restart and with a new grant', async () => {
  const f = await source([1, 2, 3].map((number) => failure(`E-${number}`)))
  await configureFactory(f, [firstTask])
  await f.scripted(...spec, '--signals', 'app-errors=2')
  const { report } = await f.factory('--parallel', '3')
  expect(report.items, JSON.stringify(report)).toHaveLength(3)
  expect(f.taken()).toHaveLength(2)
  const shown = await f.scripted(...spec, '--signals', 'app-errors=2')
  expect(shown).toContain(
    'starts at most 2 in seven days, and 2 without your review. It started 2, and 2 wait.',
  )
  expect(shown).toContain('Each correction ends in a draft, with a test that failed before it.')
  await f.factory()
  expect(f.taken()).toHaveLength(2)
  // Another rule is another source, until somebody grants it again.
  await f.scripted(...spec, '--signals', 'app-errors=5')
  await f.user('set', 'signals.app-errors.when', 'people >= 1')
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect(f.taken()).toHaveLength(2)
  expect(await f.scripted('policy', 'show')).toContain('rules changed after the grant')
})

// Which ones go first with each setting is in test/signals/order.test.ts.
it.concurrent('puts the urgent corrections before the queue and the others after it', async () => {
  const f = await source([failure('E-1', { people: 40 }), failure('E-2', { people: 60 })])
  await configureFactory(f, [firstTask])
  await f.user('set', 'queue-signals', 'urgent')
  await f.user('set', 'signals.app-errors.urgent', 'people >= 50')
  await f.scripted(...spec, '--signals', 'app-errors=2')
  await f.factory()
  const started = listRuns(f.store, { repo: f.project })
    .map((run) => ({ ...run, at: f.events(run.slug)[0]?.at ?? '' }))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ signal, tracker }) => signal?.item ?? tracker?.id)
  expect(started).toEqual(['E-2', '31', 'E-1'])
})

// Any other reach goes through the same limit, which test/policy/own-work.test.ts covers.
it.concurrent('ends at the draft when the policy goes on to the integration branch', async () => {
  const f = await source([failure('E-1')])
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec,result,ready,integrate',
      '--until',
      'integrated',
    ],
    ...['--integration', 'review/queue', ...HOURS],
    ...['--signals', 'app-errors=1'],
  )
  const { report } = await f.factory()
  expect(report.items[0], JSON.stringify(report)).toMatchObject({ endpoint: 'draft' })
  const run = f.runOf('E-1')
  expect([Boolean(run.pr?.url), Boolean(run.ready), Boolean(run.integrated)]).toEqual([
    true,
    false,
    false,
  ])
  expect(f.pullRequest()).toMatchObject({ isDraft: true, baseRefName: 'main' })
})

it.concurrent('does not start again what the person dropped', async () => {
  const f = await source([failure('E-1')])
  await f.scripted(...spec, '--signals', 'app-errors=3')
  await f.factory()
  const { id } = f.runOf('E-1')
  appendEvent(f.store, id, f.project, { type: 'run.dropped', reason: 'Not worth it' })
  await f.factory()
  expect(f.runs()).toHaveLength(1)
  expect(await f.scripted('signals')).toContain('its work was dropped: Not worth it')
})
