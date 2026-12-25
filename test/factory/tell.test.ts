// The person hears once of each cause that they chose, and of nothing while it is quiet (#550).
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { isQuiet, quietHours } from '../../src/factory/notice-rules.js'
import { parkedRuns } from '../../src/factory/notify.js'
import {
  emptyNotice,
  type Known,
  pauseNotices,
  policyNotices,
  reviewNotices,
  tellNotices,
} from '../../src/factory/tell.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { withLocationEnv } from '../../src/state/location.js'
import { readNotices } from '../../src/state/notices.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent, writeRepositoryState } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { watchFixture } from './watch-fixture.js'

const [first, second] = QUEUE
const HOUR = 60 * 60_000
const grant = ['policy', 'grant', '--points', 'spec', '--until', 'planned']
type Watch = ReturnType<typeof watchFixture>
/** In the time of the machine, as the quiet hours are. */
const local = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime()

const teller = (f: Watch) => {
  const io = memoryIo(f.project, f.env)
  const place = { root: f.project, store: f.store, io }
  const within = <T>(body: () => T) => withLocationEnv(f.env, body)
  const tell = (
    known: Known,
    now = local(1, 12),
    more: Partial<Parameters<typeof tellNotices>[1]> = {},
  ) => within(() => tellNotices(place, { now, retry: true, known, ...more }))
  return { place, tell, within, kinds: () => f.sent().map((sent) => sent.WHOLELOOP_NOTIFY_KIND) }
}
const pause = (since: string) =>
  pauseNotices({ kind: 'base', since, message: 'npm test fails on main.', next: 'Correct main.' })

it.each([
  ['22:00-08:00', 23, true],
  ['22:00-08:00', 3, true],
  ['22:00-08:00', 8, false],
  ['22:00-08:00', 21, false],
  ['13:00-15:00', 14, true],
  ['13:00-15:00', 15, false],
  ['none', 3, false],
])('reads %s at %i:00', (value, hour, expected) => {
  expect(isQuiet(value, local(1, hour))).toBe(expected)
})

it.each(['22:00', '22-08', '08:00-08:00', '22:00-24:00', '22:00-08:00-09:00'])(
  'refuses %s as quiet hours',
  (value) => {
    expect(quietHours(value)).toBeUndefined()
  },
)

it('sends each kind that was chosen once for each cause, with its next step', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  await f.scripted(...grant)
  const { place, tell, within, kinds } = teller(f)
  const [ends] = within(() =>
    policyNotices(place, Date.parse(storedPolicy(f.store, f.project)?.expiresAt ?? '') - HOUR),
  )
  const id = f.parked(first, 'shorten-titles')
  appendEvent(f.store, id, f.project, {
    type: 'pr.opened',
    url: 'https://example.com/pr/7',
    number: 7,
  })
  const merges = [{ url: 'https://example.com/pr/8', frees: ['pad-titles', 'trim-titles'] }]
  const all = (since: string): Known => ({
    policy: ends ? [ends] : [],
    paused: pause(since),
    review: within(() => reviewNotices(place, merges as never)),
    empty: [emptyNotice],
  })
  await tell(all('2026-12-01T10:00:00.000Z'))
  // Only what needs the person is sent without a choice.
  expect(kinds().sort()).toEqual(['paused', 'policy'])
  expect(f.sent().find((sent) => sent.WHOLELOOP_NOTIFY_KIND === 'policy')).toMatchObject({
    WHOLELOOP_NOTIFY_SLUG: 'factory',
    WHOLELOOP_NOTIFY_TEXT: expect.stringContaining('The policy ends at '),
    WHOLELOOP_NOTIFY_NEXT: 'wl policy extend --expires 7',
  })
  await f.scripted('config', 'set', 'notify-about', 'policy,paused,review,empty')
  for (const _ of [1, 2]) await tell(all('2026-12-01T10:00:00.000Z'))
  expect(kinds().sort()).toEqual(['empty', 'paused', 'policy', 'review', 'review'])
  expect(
    f
      .sent()
      .filter((sent) => sent.WHOLELOOP_NOTIFY_KIND === 'review')
      .map((sent) => [sent.WHOLELOOP_NOTIFY_URL, sent.WHOLELOOP_NOTIFY_TEXT])
      .sort(),
  ).toEqual([
    ['https://example.com/pr/7', 'A pull request waits for you: https://example.com/pr/7.'],
    [
      'https://example.com/pr/8',
      'A pull request waits for you: https://example.com/pr/8. Its merge lets pad-titles and trim-titles go on.',
    ],
  ])
  // A pass that could not look at something does not take it as ended.
  await tell({})
  await tell(all('2026-12-01T10:00:00.000Z'))
  expect(f.sent()).toHaveLength(5)
  await tell({ paused: [], empty: [] })
  await tell(all('2026-12-01T16:00:00.000Z'))
  expect(kinds().slice(5).sort()).toEqual(['empty', 'paused'])
  await f.scripted('config', 'set', 'notify-about', 'none')
  await tell(all('2026-12-01T18:00:00.000Z'))
  expect(f.sent()).toHaveLength(7)
}, 30_000)

it('joins in one message what waited for the morning, across midnight and a restart', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  await f.scripted(...grant)
  await f.scripted('config', 'set', 'notify-quiet', '22:00-08:00')
  const night = teller(f)
  const id = f.parked(second, 'normalize-titles')
  const run = listRuns(f.store, { repo: f.project }).filter((one) => one.id === id)
  const parked = night.within(() =>
    parkedRuns(night.place.io, f.store, f.project, run, true, []).due.map((told) => ({
      ...told,
      since: new Date(local(1, 23)).toISOString(),
    })),
  )
  expect(parked).toHaveLength(1)
  const ended = [{ key: 'ended', text: 'The policy ended.', next: 'wl policy extend --expires 7' }]
  await night.tell({ paused: pause('early') }, local(1, 22, 30), { parked })
  await night.tell({ paused: [], policy: ended }, local(2, 3), { parked })
  await night.tell({ paused: pause('late') }, local(2, 7, 59), { parked })
  expect(f.sent()).toEqual([])
  // Nothing of it was only in memory.
  const morning = teller(f)
  await morning.tell({ paused: pause('late'), policy: ended }, local(2, 8, 5), { parked })
  expect(f.sent()).toEqual([
    {
      WHOLELOOP_NOTIFY_SLUG: 'factory',
      WHOLELOOP_NOTIFY_KIND: 'several',
      WHOLELOOP_NOTIFY_TEXT: expect.stringMatching(
        /^3 things while it was quiet:\n- normalize-titles: Which character .*\n- The policy ended\. Next: wl policy extend --expires 7\n- Nothing new since late: /,
      ),
      WHOLELOOP_NOTIFY_NEXT: 'wl status',
    },
  ])
  // The log of the run knows that its question was sent, and nothing is sent again.
  const again = morning.within(() =>
    parkedRuns(morning.place.io, f.store, f.project, run, true, []),
  )
  expect(again.due).toEqual([])
  await morning.tell({ paused: pause('late'), policy: ended }, local(2, 9))
  expect(f.sent()).toHaveLength(1)
}, 30_000)

it('tries a message three times, once for each pass, and never stops the work for it', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier(1)
  await f.scripted(...grant)
  const { place, tell } = teller(f)
  const counts: number[] = []
  for (const retry of [true, false, true, true, true]) {
    await tell({ paused: pause('now') }, undefined, { retry })
    counts.push(f.sent().length)
  }
  expect(counts).toEqual([1, 1, 2, 3, 3])
  expect(readNotices(f.store, f.project).notices).toEqual([
    expect.objectContaining({ kind: 'paused', sends: 3, state: 'failed' }),
  ])
  const notes: string[] = []
  await withLocationEnv(f.env, () =>
    tellNotices(place, {
      ...{ now: local(1, 12), retry: true, notes },
      known: { policy: [{ key: 'a', text: undefined as never, next: 'b' }] },
    }),
  )
  expect(notes).toEqual([expect.stringMatching(/^The person was not told: /)])
}, 30_000)

it('sums up each day or each week, and says nothing about one without work', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  await f.scripted(...grant)
  await f.scripted('config', 'set', 'notify-about', 'summary')
  const { tell } = teller(f)
  const today = new Date()
  const day = (days: number, hour = 9) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour).getTime()
  await tell({}, day(0, 0))
  f.parked(first, 'shorten-titles')
  const done = f.parked(second, 'normalize-titles')
  appendEvent(f.store, done, f.project, {
    type: 'headless.stopped',
    stop: { reason: 'endpoint', message: 'It is planned.', next: 'Build it.' },
  })
  await tell({}, day(0, 23))
  expect(f.sent()).toEqual([])
  for (const hour of [9, 12]) await tell({}, day(1, hour))
  expect(f.sent()).toEqual([
    expect.objectContaining({
      WHOLELOOP_NOTIFY_KIND: 'summary',
      WHOLELOOP_NOTIFY_TEXT: expect.stringMatching(
        /^Since \S+: 1 done \(normalize-titles\) and 1 waiting for you \(shorten-titles\)\. \S+ of work and 8 output tokens\.$/,
      ),
      WHOLELOOP_NOTIFY_NEXT: expect.stringMatching(/^wl factory report --since /),
    }),
  ])
  await f.scripted('config', 'set', 'notify-summary', 'week')
  const monday = 14 - ((today.getDay() + 6) % 7)
  for (const later of [monday, monday + 1, monday + 6]) await tell({}, day(later))
  expect(f.sent()).toHaveLength(2)
}, 30_000)

it('says from the watch that the policy ends, that it ended and that nothing is left', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.notifier()
  await f.scripted(...grant)
  await f.scripted('config', 'set', 'notify-about', 'policy,empty')
  await f.scripted('config', 'set', 'notify-before', '48')
  const ends = (ms: number) =>
    writeRepositoryState(f.store, 'policy', f.project, {
      ...storedPolicy(f.store, f.project),
      ...{ changedAt: '2026-01-01T00:00:00.000Z' },
      expiresAt: new Date(Date.now() + ms).toISOString(),
    })
  const shown: string[] = []
  const look = async () => {
    shown.push(await f.scripted('status'))
  }
  // The queue is read again at the pass that comes after the last task.
  await f.watch([() => {}, look, () => ends(30 * HOUR), look, () => ends(1)])
  await look()
  expect(shown[0]).toContain('There are no tasks left to take.')
  expect(shown[1]).toMatch(/The policy ends at \S+\..* Next: wl policy extend --expires 7/)
  expect(shown.at(-1)).toContain('The policy ended at ')
  expect(f.sent().map((sent) => sent.WHOLELOOP_NOTIFY_KIND)).toEqual(['empty', 'policy', 'policy'])
}, 30_000)
