// A policy approves only the person's own words, so a changed criterion is named while it can still
// be restored in the same turn.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { openWorkFolder, specPath } from '../../src/workspace/paths.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'default-empty-titles'
const first = 'An empty title returns the text the person chose'
const second = 'The `count` stays the same'
const checked = (text: string) => `- [ ] ${text} — checked by test "titles"`
const spec = (...criteria: string[]) =>
  `# Empty titles\n\n## Goal\nName them.\n\n## Context\nThey print nothing.\n\n## Acceptance criteria\n${criteria.map(checked).join('\n')}\n\n## Checks\nnode titles.test.js\n\n## Open questions\n`

function planned(text: string, tracker = true, more = '') {
  const repo = tempRepo({
    'package.json': '{"scripts":{"test":"node titles.test.js"}}',
    'titles.test.js': '',
  })
  const store = tempDir()
  appendEvent(store, newRunId(slug), repo, {
    type: 'plan.started',
    slug,
    workType: 'fix',
    ...(tracker
      ? {
          tracker: {
            id: '12',
            title: 'Empty titles',
            body: `## Acceptance criteria\n- [ ] ${first}\n- [ ] ${second}${more}`,
            url: 'https://tracker.invalid/12',
          },
        }
      : {}),
  })
  const file = specPath(repo, slug)
  openWorkFolder(repo, slug)
  writeFileSync(file, text)
  return async (...args: string[]) => {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
}

it.each([
  ['a changed criterion', [first.replace(/the text.+/, '`Untitled`'), second], [first]],
  ['a missing criterion', [first], [second]],
  ['both', ['Titles have a default'], [first, second]],
])('names %s in the check and in the refusal', async (_name, criteria, changed) => {
  const wl = planned(spec(...criteria))
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  const { code, out } = await wl('plan', 'check', slug)
  expect(code).toBe(0)
  expect(out).toContain(
    [
      'The tracker item has criteria that the spec does not keep word for word. Restore them before asking for the approval:',
      ...changed.map((line) => `- [ ] ${line}`),
      'Put an answer of the person in the Context, or in a criterion of its own next to the original.',
      'Next: ',
    ].join('\n'),
  )
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out).changedCriteria).toEqual(
    changed,
  )
  const refused = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(refused.code).toBe(3)
  expect(refused.err).toContain(
    `does not preserve the tracker item’s written acceptance criteria: ${changed.map((line) => `“${line}”`).join(', ')}.`,
  )
})

it.each([
  ['keeps its criteria', [first, 'It is `Untitled`', second.replaceAll('`', '')], true],
  ['has no tracker item', ['Titles have a default'], false],
])('prints nothing new for a spec that %s', async (_name, criteria, tracker) => {
  const wl = planned(spec(...criteria), tracker)
  expect((await wl('plan', 'check', slug)).out).not.toContain('tracker item')
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out)).not.toHaveProperty(
    'changedCriteria',
  )
})

const measured = (target: string, baseline: string, days = 'Checkpoints: D+1') =>
  `\n\n## Measurement plan\n| Metric | Kind | Baseline | Target | Source | Window | Closing rule |\n| --- | --- | --- | --- | --- | --- | --- |\n| empty-titles | adoption | ${baseline} | ${target} | metric.empty-titles | one day | close after a day |\n\n${days}\n`
const unread = 'unverified — read before the merge'

it.each([
  ['has no table', '', ['empty-titles: at most 1', 'Checkpoints: D+1']],
  ['changes a target', measured('at most 9', unread), ['empty-titles: at most 1']],
  ['drops the dates', measured('at most 1', unread, ''), ['Checkpoints: D+1']],
])('asks for the measurement plan of the item when the spec %s', async (_name, plan, changed) => {
  const wl = planned(spec(first, second) + plan, true, measured('at most 1', unread))
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  expect((await wl('plan', 'check', slug)).out).toContain(
    `the spec does not keep it:\n${changed.map((line) => `- ${line}`).join('\n')}\nCopy the Measurement plan section`,
  )
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out).changedMeasures).toEqual(
    changed,
  )
  const refused = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(refused.code).toBe(3)
  expect(refused.err).toContain(`that it will be measured: “${changed.join('”, “')}”.`)
})

it('keeps a measure whose source has an explanation in the item', async () => {
  const plan = measured('at most 1', unread)
  const item = plan.replace('metric.empty-titles', 'metric.empty-titles, which support counts')
  const check = async (text: string) =>
    JSON.parse((await planned(text, true, item)('plan', 'check', slug, '--json')).out)
  expect((await check(spec(first, second))).changedMeasures).toHaveLength(2)
  expect(await check(spec(first, second) + plan)).not.toHaveProperty('changedMeasures')
})

it.each([
  ['with a measurement plan', measured('at most 1', unread), 1],
  ['without one', '', 0],
])('counts a Success line for the person that nobody asked for, %s', async (_name, plan, count) => {
  const line = 'People stop reporting it — checked by the person'
  const success = `\n\n## Success\n- [ ] ${line}\n`
  const text = spec(first, second) + plan + success
  const checks = async (item: string) =>
    JSON.parse((await planned(text, true, item)('plan', 'check', slug, '--json')).out).personChecks
  expect(await checks(plan)).toEqual(count ? [line] : undefined)
  expect(await checks(plan + success)).toBeUndefined()
})

it.each([
  [
    'reads a baseline',
    measured('at most 1', '12 measured 2026-12-01 · support'),
    measured('at most 1', unread),
  ],
  [
    'starts from a table that wl cannot read',
    '',
    '\n\n## Measurement plan\nWe count the reports by hand.',
  ],
])('accepts a spec that %s', async (_name, plan, item) => {
  const wl = planned(spec(first, second) + plan, true, item)
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  expect((await wl('plan', 'check', slug)).out).not.toContain('tracker item')
  const { code, err } = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(code, err).toBe(0)
})

it.each([
  ['restores', 'rewrite', { endpoint: 'planned' }],
  [
    'does not restore',
    'rewrite-only',
    {
      stop: expect.objectContaining({
        reason: 'person',
        message: expect.stringContaining(`criteria: “${first} — checked by test`),
      }),
    },
  ],
])('ends the turn of a client that %s a criterion it rewrote', async (_name, mode, item) => {
  const f = watchFixture()
  await configureFactory(f, [OPEN_QUESTION])
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'planned',
    '--hours',
    '0.1,1',
  )
  await f.watch([f.stop])
  const { slug: name } = f.runFor('32')
  await f.scripted('answer', name, 'Use Untitled.')
  f.env.WHOLELOOP_TEST_RUN_MODE = mode
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([expect.objectContaining({ id: '32', ...item })])
  // One turn asked and one used the answer.
  expect(f.runFor('32').headless?.turns).toHaveLength(2)
})
