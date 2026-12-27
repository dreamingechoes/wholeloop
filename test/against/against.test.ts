// The best case against a decision (#528), over real processes and a real store: it argues with the
// recorded evidence only, and whatever happens to it, the person can still decide.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { frameEvidence, learnEvidence } from '../../src/against/evidence.js'
import { run } from '../../src/cli/run.js'
import { leftUnsaid } from '../../src/state/opposing-case.js'
import type { RunState } from '../../src/state/run-state.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, newRunId, writeRunFile } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture } from '../run/headless-fixture.js'

type Fixture = Awaited<ReturnType<typeof fixture>>
/** The session of the person, whose words no reader sees. */
const SESSION = { OPENCODE_SESSION_ID: 'deciding-session' }
const PROBLEM = 'slow-exports'
const CHANGE = 'launch-newsletter'

const FRAME = `---
slug: ${PROBLEM}
type: problem
---
# Exports time out for large accounts

## Problem
Accounts with more than a year of data cannot export their month.

## Owner
The reports team decides.

## Evidence
- Three of the last ten requests are about exports. Source: the support inbox, since March.
- The slowest export takes 58 seconds.
  Source: the service dashboard.

## Unknowns
- How many accounts have the problem without asking?

## Success measure
No request about exports in the month after the release.
`
const SPEC = `---
slug: ${CHANGE}
status: draft
---
# Launch the newsletter

## Goal
More readers sign up.

## Acceptance criteria
- [ ] The form is there — checked by test "shows the form"

## Risks
- People could unsubscribe because of the number of messages.

## Success
- [ ] The form is on the page — checked by command "true"

## Measurement plan

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signups | adoption | 20 (declared 2027-01-02 · the owner) | at least 24 | metric.signups | one month | close in February |
| unsubscriptions | guardrail | not instrumented | at most 5 | metric.unsubscriptions | one month | close in February |

## Checks
npm test
`

const prepared = repeatFixture(
  async () => {
    const f = await fixture()
    await f.invoke(['frame', 'start', PROBLEM, 'Exports time out'], SESSION)
    const folder = join(f.root, '.wholeloop', 'work', PROBLEM)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'problem.md'), FRAME)
    await f.invoke(['config', 'bind', 'metric.signups', 'command', 'echo 24'])
    const id = newRunId(CHANGE)
    const record = (event: Parameters<typeof appendEvent>[3]) =>
      appendEvent(f.store, id, f.root, event)
    record({ type: 'plan.started', slug: CHANGE, workType: 'feat' })
    writeRunFile(f.store, id, 'spec.md', SPEC)
    const mergedAt = new Date().toISOString()
    record({
      type: 'pr.merged',
      url: 'https://github.com/example/fixture/pull/7',
      number: 7,
      commit: 'abc1234',
      mergedAt,
    })
    return f
  },
  (f) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)

interface Plan {
  says?: string[][]
  calls?: string[][]
  hangs?: boolean
  fails?: boolean
}
const settles = ['--settles', 'Read the inbox for one more month.']
const point = (text: string, evidence?: string) => [
  ...['--point', text],
  ...(evidence ? ['--evidence', evidence] : []),
]
const reader = (plan: Plan, extra: NodeJS.ProcessEnv = {}) => ({
  ...{ ...SESSION, WHOLELOOP_TEST_CASE: JSON.stringify(plan) },
  ...extra,
})
const logged = (f: Fixture) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
const promptOf = (f: Fixture) => logged(f).find((line) => line.case)?.prompt as string
const factsOf = (prompt: string) => prompt.slice(prompt.indexOf('# Facts')).split('\n').slice(1)
const numberOf = (prompt: string, words: string) =>
  String(factsOf(prompt).findIndex((fact) => fact.includes(words)) + 1)
const frame = (f: Fixture, option: string, env: NodeJS.ProcessEnv) =>
  f.invoke(['frame', 'decide', PROBLEM, '--against', option], env)
const looked = async () => {
  const f = await prepared()
  const first = await f.invoke(['learn', CHANGE, '--no-wait'], SESSION)
  expect(first.code, first.err).toBe(0)
  return f
}

describe('the facts of a framed problem', () => {
  it('keeps each source, and says what nobody knows', () => {
    expect(frameEvidence(FRAME)).toEqual([
      {
        text: 'Problem: Accounts with more than a year of data cannot export their month.',
        label: 'the frame',
      },
      { text: 'Owner: The reports team decides.', label: 'the frame' },
      {
        text: 'Three of the last ten requests are about exports.',
        label: 'the support inbox, since March',
      },
      { text: 'The slowest export takes 58 seconds.', label: 'the service dashboard' },
      { text: 'Not known: How many accounts have the problem without asking?', label: 'missing' },
      {
        text: 'Success measure: No request about exports in the month after the release.',
        label: 'the frame',
      },
    ])
  })

  it('has nothing missing when the frame says so', () => {
    const known = FRAME.replace(/- How many.*/, 'None known.')
    expect(frameEvidence(known).some(({ label }) => label === 'missing')).toBe(false)
  })
})

it.each(['go', 'hold', 'drop'])(
  'argues against %s with the frame, and nothing else',
  async (option) => {
    const f = await prepared()
    const { code, result, err } = await frame(
      f,
      option,
      reader({ says: [point('Three requests are few.', '3'), settles] }),
    )
    expect(code, err).toBe(0)
    const prompt = promptOf(f)
    const doing = { go: 'going ahead with it', hold: 'putting it on hold', drop: 'dropping it' }[
      option
    ]
    expect(prompt).toContain(`the strongest honest case against ${doing}`)
    expect(factsOf(prompt)).toHaveLength(6)
    expect(factsOf(prompt)[2]).toBe(
      '3. Three of the last ten requests are about exports. (the support inbox, since March)',
    )
    expect(result.case).toMatchObject({
      option,
      points: [{ point: 'Three requests are few.', evidence: [3] }],
      settles: 'Read the inbox for one more month.',
    })
    // Nothing was decided.
    expect(findRun(f.store, f.root, PROBLEM)).toMatchObject({ phase: 'framing' })
  },
)

it.each(['keep', 'iterate', 'remove'])(
  'argues against %s with what was read after the release',
  async (option) => {
    const f = await looked()
    const asked = await f.invoke(
      ['learn', CHANGE, '--against', option],
      reader({ says: [settles] }),
    )
    expect(asked.code, asked.err).toBe(0)
    const facts = factsOf(promptOf(f)).join('\n')
    expect(facts).toMatch(
      /signups \(adoption\) was 24 .*before \(declared.*target is at least 24.*met it\. \(observed\)/,
    )
    expect(facts).toContain(
      'Risks: People could unsubscribe because of the number of messages. (planned)',
    )
    expect(facts).toMatch(/unsubscriptions \(guardrail\) has no reading.*at most 5\. \(missing\)/)
    expect(facts).toMatch(/The form is on the page.*passed.*\(observed\)/)
    expect(findRun(f.store, f.root, CHANGE)).toMatchObject({ phase: 'released', learned: null })
  },
)

it('names what is missing when its reader does not, and leaves out a point without evidence', async () => {
  const f = await prepared()
  const env = reader({
    says: [
      point('The team has better things to do.'),
      point('Somebody said so.', '42'),
      point('The slowest one still ends.', '4,4'),
      settles,
    ],
  })
  await frame(f, 'go', env)
  const own = findRun(f.store, f.root, PROBLEM)?.cases?.at(-1)
  expect(own).toMatchObject({ points: [{ evidence: [4] }], dropped: 2 })
  expect(own && leftUnsaid(own)).toEqual([
    { text: 'Not known: How many accounts have the problem without asking?', label: 'missing' },
  ])
  expect(
    logged(f)
      .filter(({ said }) => said)
      .map(({ status }) => status),
  ).toEqual([1, 1, 0, 0])
  expect(await f.text(['log', PROBLEM])).toContain(
    'Read the case against going ahead with it: 1 point',
  )
})

it('says it to a person in half a minute, with the label of each fact', async () => {
  const f = await prepared()
  const says = [point('Three requests are few, and nobody counted the accounts.', '3,5'), settles]
  const io = memoryIo(f.root, f.environment(reader({ says })))
  expect(await run(['frame', 'decide', PROBLEM, '--against', 'go'], io)).toBe(0)
  expect(io.stdout.join('\n').split('\n')).toEqual([
    'The case against going ahead with it:',
    '- Three requests are few, and nobody counted the accounts. (the support inbox, since March, missing)',
    'What would settle it: Read the inbox for one more month.',
    'Read by opencode fixture/local, from 6 recorded facts.',
    'Next: show it to the person as it is, and then ask for their decision with every option.',
  ])
})

it('holds nothing back, and is recorded next to the decision', async () => {
  const f = await looked()
  const says = [point('Nobody read it.', '1'), settles]
  await f.invoke(['learn', CHANGE, '--against', 'keep'], reader({ says }))
  const decide = (decision: string) =>
    f.invoke(['learn', CHANGE, '--decision', decision, '--note', 'It works.', '--no-wait'])
  expect((await decide('keep')).code).toBe(0)
  expect(findRun(f.store, f.root, CHANGE)?.learned).toEqual({
    ...{ decision: 'keep', note: 'It works.', against: 'keep' },
  })
  expect(await f.text(['log', CHANGE])).toContain(
    'Decided to keep, after the case against keeping it: It works.',
  )
  // Another decision needs a case of its own.
  expect((await decide('iterate')).code).toBe(0)
  expect(findRun(f.store, f.root, CHANGE)?.learned).not.toHaveProperty('against')
})

it.each([
  ['fails', { fails: true }, {}, /There is no case|stopped/],
  ['ends without a word', {}, {}, /without saying what would settle it/],
  ['takes too long', { hangs: true }, { WHOLELOOP_AGAINST_MS: '400' }, /reached its limit/],
] as const)('goes on to the decision when its reader %s', async (_, plan, extra, problem) => {
  const f = await prepared()
  const { code, result } = await frame(f, 'go', reader(plan, extra))
  expect(code).toBe(1)
  expect(result.case.problem).toMatch(problem)
  expect(result.next).toContain('ask the person for their decision without it')
  const decided = await f.invoke(['frame', 'decide', PROBLEM, 'go', '--note', 'It hurts.'])
  expect(decided.code, decided.err).toBe(0)
  expect(findRun(f.store, f.root, PROBLEM)?.frame).toEqual({ decision: 'go', note: 'It hurts.' })
})

it('never lets the reader decide, or do anything else', async () => {
  const f = await prepared()
  const calls = [
    ['frame', 'decide', PROBLEM, 'drop', '--note', 'No.'],
    ['frame', 'decide', PROBLEM, '--against', 'go'],
    ['learn', PROBLEM, '--decision', 'remove', '--note', 'No.'],
    ['frame', 'decide', CHANGE, '--point', 'Another work.', '--evidence', '1'],
    ['status'],
  ]
  await frame(f, 'go', reader({ calls, says: [settles] }))
  expect(
    logged(f)
      .filter(({ called }) => called)
      .map(({ status }) => status),
  ).toEqual([...[3, 3, 3, 3, 3]])
  expect(findRun(f.store, f.root, PROBLEM)?.frame).toBeUndefined()
})

it('refuses a point outside the turn, and a case before anything was read', async () => {
  const f = await prepared()
  const alone = await f.invoke(['frame', 'decide', PROBLEM, ...point('Mine.', '1')], SESSION)
  expect(alone).toMatchObject({ code: 3 })
  const early = await f.invoke(['learn', CHANGE, '--against', 'keep'], reader({}))
  expect(early).toMatchObject({ code: 3 })
  expect(early.result.message).toContain('Nothing was read')
  expect(await f.invoke(['learn', CHANGE, '--against', 'continue'], SESSION)).toMatchObject({
    code: 2,
  })
})

it('uses its own client and model, or else those of a review', async () => {
  const f = await prepared()
  await f.invoke(['config', 'set', 'review-model', 'fixture/reviewer'])
  const first = await frame(f, 'go', reader({ says: [settles] }))
  expect(first.result.case).toMatchObject({ client: 'opencode', model: 'fixture/reviewer' })
  await f.invoke(['config', 'set', 'against-model', 'fixture/critic'])
  const second = await frame(f, 'go', reader({ says: [settles] }))
  expect(second.result.case.model).toBe('fixture/critic')
  expect((await f.invoke(['cost', PROBLEM])).result.models).toMatchObject([
    { model: 'fixture/reviewer', against: true, turns: 1 },
    { model: 'fixture/critic', against: true, turns: 1 },
  ])
})

it('is asked for once for each decision, only when the setting is on', async () => {
  const f = await prepared()
  const next = async () => (await f.text(['learn', CHANGE, '--no-wait'])).split('\n').at(-1)
  expect(await next()).toMatch(/^Next: ask the person whether/)
  await f.invoke(['config', 'set', 'decision-against', 'on'])
  expect(await next()).toContain(`wl learn ${CHANGE} --against <keep|iterate|remove>`)
  expect(await f.text(['frame', 'start', 'other-problem', 'Another problem'])).toContain(
    'wl frame decide other-problem --against <go|hold|drop>',
  )
  // One that failed counts too: nobody should wait twice for advice.
  await f.invoke(['learn', CHANGE, '--against', 'keep'], reader({ fails: true }))
  expect(await next()).toMatch(/^Next: ask the person whether/)
})

it('closes a case whose command is gone before it starts another', async () => {
  const f = await prepared()
  const id = findRun(f.store, f.root, PROBLEM)?.id ?? ''
  appendEvent(f.store, id, f.root, {
    type: 'decision.case-started',
    ...{ case: 'case-gone', option: 'go', evidence: [], client: 'opencode', model: null },
    // No process has this number, so there is nothing to stop.
    ...{ pid: 2 ** 30, process: 'Thu Jan  1 00:00:00 2026' },
  })
  expect((await frame(f, 'go', reader({ says: [settles] }))).code).toBe(0)
  const cases = findRun(f.store, f.root, PROBLEM)?.cases
  expect(cases).toMatchObject([{ id: 'case-gone', problem: 'It was interrupted.' }, {}])
  expect(cases?.some(({ working }) => working)).toBe(false)
})

it('gives the date of the reading that comes after the one being decided', () => {
  const at = (day: number) => new Date(Date.UTC(2027, 0, 10 + day)).toISOString()
  const checkpoint = {
    ...{ day: 7, due: at(7), anchor: at(0), window: { start: at(0), end: at(7) } },
    ...{ impact: [], success: [], recordedAt: at(7), decision: null, note: null },
  }
  const facts = (days: number[]) =>
    learnEvidence({ slug: CHANGE } as RunState, [], SPEC, [checkpoint], days)?.map(
      ({ text }) => text,
    )
  expect(facts([7, 30])).toContain('The next reading is at D+30, on 2027-02-09.')
  expect(facts([7])?.join()).not.toContain('next reading')
})

it('asks for a shorter point, because nobody reads a paragraph before deciding', async () => {
  const f = await prepared()
  const long = 'Three requests are few. '.repeat(10)
  await frame(f, 'go', reader({ says: [point(long, '3'), settles] }))
  const [first] = logged(f).filter(({ said }) => said)
  expect(first).toMatchObject({ status: 2 })
  expect(first.answer).toContain('at most 180')
  expect(findRun(f.store, f.root, PROBLEM)?.cases?.at(-1)?.points).toEqual([])
})
