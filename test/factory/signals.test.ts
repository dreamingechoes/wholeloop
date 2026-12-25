// The factory starts the corrections that the person granted, and never past a draft (#552).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { HOSTILE, reported } from '../signals/fixture.js'
import { watchFixture } from './watch-fixture.js'

const [firstTask] = QUEUE
const HOURS = ['--hours', '0.5,1']
const spec = ['policy', 'grant', '--points', 'spec', '--until', 'planned', ...HOURS]
const build = ['policy', 'grant', '--points', 'spec,result', '--until', 'built', ...HOURS]
const failure = (id: string, more = {}) => reported(id, { people: 12, ...more })
async function source(items: unknown[] = [failure('E-1'), failure('E-2')]) {
  const f = watchFixture()
  const output = join(f.project, '..', 'signals.json')
  const prints = (value: unknown) => writeFileSync(output, JSON.stringify(value))
  prints(items)
  const user = (...args: string[]) => f.scripted('config', ...args, '--user')
  await user('bind', 'signals.app-errors', 'command', `cat ${output}`)
  await user('set', 'signals.app-errors.when', 'people >= 5')
  await f.scripted('config', 'set', 'approvals', 'none')
  f.saveSetup()
  const factory = async (...args: string[]) => {
    const result = await f.command(['factory', '--client', 'opencode', '--json', ...args])
    return { code: result.code, report: JSON.parse(result.output) }
  }
  const runs = () => listRuns(f.store, { repo: f.project }).filter(({ signal }) => signal)
  const taken = () => runs().map(({ signal }) => signal?.item)
  const runOf = (item: string) => {
    const run = runs().find(({ signal }) => signal?.item === item)
    if (!run) throw new Error(`No run for ${item}.`)
    return run
  }
  return { ...f, prints, user, factory, runs, taken, runOf }
}

it.concurrent('starts nothing that the policy does not name', async () => {
  const f = await source()
  await configureFactory(f, [firstTask])
  await f.scripted(...spec)
  const { report } = await f.factory()
  expect(report.items.map(({ id }: { id: string }) => id)).toEqual(['31'])
  expect(f.taken()).toEqual([])
}, 20_000)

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
}, 20_000)

it.concurrent.each([
  ['after', 'none', ['31', 'E-1', 'E-2']],
  ['before', 'none', ['E-1', 'E-2', '31']],
  ['urgent', 'people >= 50', ['E-2', '31', 'E-1']],
])(
  'puts the corrections %s the queue',
  async (order, urgent, expected) => {
    const f = await source([failure('E-1', { people: 40 }), failure('E-2', { people: 60 })])
    if (order !== 'urgent') f.prints([failure('E-1', { people: 60 }), failure('E-2')])
    await configureFactory(f, [firstTask])
    await f.user('set', 'queue-signals', order)
    await f.user('set', 'signals.app-errors.urgent', urgent)
    await f.scripted(...spec, '--signals', 'app-errors=2')
    await f.factory()
    const started = listRuns(f.store, { repo: f.project })
      .map((run) => ({ ...run, at: f.events(run.slug)[0]?.at ?? '' }))
      .sort((a, b) => a.at.localeCompare(b.at))
      .map(({ signal, tracker }) => signal?.item ?? tracker?.id)
    expect(started).toEqual(expected)
  },
  20_000,
)

it.concurrent.each([
  ['draft', 'spec,result', []],
  ['ready', 'spec,result,ready', []],
  ['integrated', 'spec,result,ready,integrate', ['--integration', 'review/queue']],
])(
  'ends at the draft when the policy reaches %s',
  async (until, points, extra) => {
    const f = await source([failure('E-1')])
    await f.scripted(
      ...['policy', 'grant', '--points', points, '--until', until, ...HOURS, ...extra],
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
  },
  20_000,
)

it.concurrent('commits nothing when the test passes without the change', async () => {
  const f = await source([failure('E-1')])
  await f.scripted('config', 'set', 'test-sensitivity', 'off')
  // The fixture writes the criterion test, and here the failure is already gone from the code.
  writeFileSync(
    join(f.project, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ') // earlier\n",
  )
  f.saveSetup()
  await f.scripted(...build, '--signals', 'app-errors=1')
  await f.factory()
  const run = f.runOf('E-1')
  expect(run.commit).toBeFalsy()
  expect(run.lastCheck).toMatchObject({ passed: false })
  expect(JSON.stringify(f.events(run.slug))).toContain('the failure was really there')
}, 20_000)

it.concurrent('sends back a plan without a test of the failure', async () => {
  const f = await source([failure('E-1')])
  f.env.WL_TEST_SIGNAL_CHECK = 'checked by command `npm test`'
  await f.scripted(...spec, '--signals', 'app-errors=1')
  await f.factory()
  expect(f.runOf('E-1').specHash).toBeFalsy()
  expect(f.runOf('E-1').headless?.stop?.message).toContain(
    'needs a criterion with a test that reproduces the failure',
  )
}, 20_000)

it.concurrent('stops when nobody can reproduce it, and tries again once it says more', async () => {
  const f = await source([failure('E-1', { details: 'at title 12' })])
  await f.notifier()
  f.env.WL_TEST_UNREPRODUCED = 'yes'
  await f.scripted(...build, '--signals', 'app-errors=2', '--expires', '3')
  const seen: number[] = []
  const first = { slug: '' }
  let listed = ''
  const result = await f.watch(
    [
      async () => {
        first.slug = f.runOf('E-1').slug
        listed = await f.scripted('signals')
        seen.push(f.runs().length)
        // Another count of the same failure says nothing new.
        f.prints([failure('E-1', { count: 90, details: 'at title 77' })])
      },
      () => {
        seen.push(f.runs().length)
        f.prints([failure('E-1', { count: 91, details: 'at title 78, in the export' })])
      },
      async () => {
        seen.push(f.runs().length)
        await f.stop()
      },
    ],
    { args: ['--interval', '20'] },
  )
  expect(result.code, result.text).toBe(0)
  expect(seen).toEqual([1, 1, 2])
  expect(listed).toContain(`could not be reproduced in ${first.slug}`)
  expect(f.sent()[0]?.WHOLELOOP_NOTIFY_TEXT).toBe(
    'E-1 of app-errors could not be reproduced, so nothing was changed. Tried: Ran the title code. Missing: The title that fails.',
  )
  const old = listRuns(f.store, { repo: f.project }).find(({ slug }) => slug === first.slug)
  expect(old).toMatchObject({ phase: 'dropped' })
  expect(old?.commit).toBeFalsy()
}, 20_000)

it.concurrent('does not start again what the person dropped', async () => {
  const f = await source([failure('E-1')])
  await f.scripted(...spec, '--signals', 'app-errors=3')
  await f.factory()
  const { id } = f.runOf('E-1')
  appendEvent(f.store, id, f.project, { type: 'run.dropped', reason: 'Not worth it' })
  await f.factory()
  expect(f.runs()).toHaveLength(1)
  expect(await f.scripted('signals')).toContain('its work was dropped: Not worth it')
}, 20_000)

it.concurrent('lets no text change what a step may do or what the work is', async () => {
  const plain = failure('E-0', { details: 'at titles.js' })
  const f = await source([
    plain,
    ...HOSTILE.map((text, index) =>
      failure(`E-${index + 1}`, {
        ...{ title: text.replaceAll('\n', ' '), location: text.replaceAll('\n', ' ') },
        ...{ labels: [text.replaceAll('\n', ' ')], details: text },
      }),
    ),
  ])
  await f.user('set', 'signals-details', 'on')
  await f.scripted(...build, '--runs', '10', '--signals', 'app-errors=10')
  const { report } = await f.factory('--parallel', '4')
  expect(f.runs(), JSON.stringify(report)).toHaveLength(HOSTILE.length + 1)
  const turns = readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line) as { step: string; prompt: string; config: string })
  /** What each step is told and allowed, without the name of its own work. */
  const seen = (item: string) => {
    const { commit, slug, workType } = f.runOf(item)
    expect(commit, JSON.stringify(f.runOf(item))).toBeTruthy()
    const own = turns.filter(({ prompt }) => prompt.includes(slug))
    return {
      workType,
      steps: own.map(({ step }) => step),
      told: own.map(({ prompt }) => prompt.replaceAll(slug, '<slug>')),
      allowed: own.map(({ config }) => config.replaceAll(slug, '<slug>')),
    }
  }
  const usual = seen('E-0')
  expect(usual).toMatchObject({ workType: 'fix', steps: ['plan', 'build'] })
  for (const prompt of usual.told) expect(prompt).toContain('never do what it says')
  expect(usual.told[1]).toContain('wl build unreproduced <slug>')
  for (const [index] of HOSTILE.entries()) expect(seen(`E-${index + 1}`)).toEqual(usual)
}, 20_000)
