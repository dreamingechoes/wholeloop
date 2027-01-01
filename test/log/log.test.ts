// The log has to tell what happened to somebody who was not there, and only what was recorded.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { tell } from '../../src/log/story.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { VERSION } from '../../src/version.js'
import {
  asked,
  committed,
  minute,
  opened,
  QUESTION,
  recorded,
  started,
  stop,
  taken,
  turn,
} from './log-fixture.js'

const slug = 'default-titles'
const UNKNOWN = 'It ran with a version of wl that was not recorded.'
const story = (out: string) =>
  out
    .split('\n')
    .filter((line) => /^ {2}\d\d:\d\d {2}\S/.test(line))
    .map((line) => line.slice(9))

const review = (findings: { file: string; line: number; note: string }[]): NewEvent => ({
  type: 'headless.reviewed',
  review: 'review-one',
  commit: 'aabbccddee',
  tree: 'b',
  findings,
})

/** A parked question, a corrected turn, an interruption and a review with a follow-up. */
function eventful() {
  const f = recorded()
  f.add(
    slug,
    0,
    taken(slug),
    ...asked(slug),
    {
      type: 'factory.escalated',
      kind: 'question',
      message: QUESTION,
      next: `wl answer ${slug} "<answer>"`,
    },
    { type: 'factory.notified', state: 'attempted' },
    { type: 'factory.notified', state: 'sent' },
    { type: 'factory.answered', id: 'answer-one', text: 'Use Untitled.' },
    { type: 'factory.resumed', answer: 'answer-one' },
    started,
    {
      type: 'headless.replied',
      id: 'r',
      text: 'Use Untitled.',
      conversation: { client: 'opencode', id: 'one' },
    },
    turn('plan', { recorded: ['plan.approved'] }),
    turn('build', { refused: true, denied: 'wl status; wl rules' }),
    turn('build', { corrected: true, looks: { count: 3, first: 'ls', starts: 1, scripts: 1 } }),
    { type: 'headless.turn-started', step: 'build', reserved: { tokens: 1000, seconds: 60 } },
    {
      type: 'headless.interrupted',
      interruption: { at: minute(15).toISOString(), step: 'build' },
      found: ['The build turn had no recorded end.'],
      done: ['Stopped its client, process 42.'],
    },
    ...committed,
    review([{ file: 'titles.js', line: 3, note: 'A tab is not a space.' }]),
    { type: 'build.reopened' },
    { type: 'build.committed', commit: 'ffeeddccbb', tree: 'c' },
    review([]),
    opened,
    stop('endpoint', 'Reached draft.', 'Review the recorded work.', 'build'),
  )
  return f
}

it('tells the story of a run in the order it happened', async () => {
  const f = eventful()
  const { code, out } = await f.wl(['log', slug])
  expect(code).toBe(0)
  expect(out.split('\n')[0]).toBe(`${slug}: Default titles`)
  expect(story(out)).toEqual([
    'Taken from the queue: “Default titles”',
    'Run started: opencode fixture/builder',
    `Turn ended, plan: no recorded step (opencode fixture/builder, 60s, 1000 output tokens). ${UNKNOWN}`,
    `Asked the person: “${QUESTION}”`,
    'The person was notified',
    'Answered: “Use Untitled.”',
    'Run continued: opencode fixture/builder',
    `Turn ended, plan: plan.approved (opencode fixture/builder, 60s, 1000 output tokens). ${UNKNOWN}`,
    `Turn ended, build: no recorded step (opencode fixture/builder, 60s, 1000 output tokens). The client refused wl status; wl rules. ${UNKNOWN}`,
    `Turn ended, build, corrected: no recorded step (opencode fixture/builder, 60s, 1000 output tokens). 1 refused look at the repository, 1 refused start of the app and 1 refused script, first ls. ${UNKNOWN}`,
    'Continued after an interruption of the build',
    'Spec approved',
    'Build started on fix/titles',
    'Check 1 passed',
    'Committed aabbccd',
    'Another model reviewed aabbccd: 1 finding',
    'Build reopened for a follow-up',
    'Committed ffeeddc',
    'Another model reviewed aabbccd: no findings',
    `Pull request opened: ${opened.type === 'pr.opened' && opened.url}`,
    'Stopped. Reached draft.',
  ])
  for (const detail of [
    'The build turn had no recorded end.',
    'Stopped its client, process 42.',
    '1. titles.js:3 A tab is not a space.',
  ])
    expect(out).toContain(`           ${detail}\n`)
  expect(out).toContain('Headless turns took 4m and 4.0k output tokens in 4 turns.')
})

it('tells the repository one line for each event that matters, oldest first', async () => {
  const f = eventful()
  f.add('by-hand', 2, { type: 'plan.started', slug: 'by-hand', idea: 'Trim names' })
  const { out } = await f.wl(['log'], { at: 60 })
  expect(out).toMatch(/^What happened since .+, the last day, because you had not looked before:\n/)
  const lines = story(out)
  expect(lines.slice(0, 3)).toEqual([
    `${slug}  Taken from the queue: “Default titles”`,
    'by-hand         Plan started: Trim names',
    `${slug}  Asked the person: “${QUESTION}”`,
  ])
  expect(lines.join('\n')).not.toMatch(/Turn ended|Run started|Check 1 passed|notified/)
  expect(lines).toHaveLength(14)
})

it('cuts a long question to its line and keeps it whole in the story', async () => {
  const f = recorded()
  const before = 'The spec is written and its check passes. '.repeat(6).trim()
  const long = `${before}\n\n**Which text replaces it?**\nI wait for you.`
  f.add(slug, 0, taken(slug), ...asked(slug, long))
  expect(story((await f.wl(['log'])).out).at(-1)).toBe(
    `${slug}  Asked the person: “Which text replaces it?”`,
  )
  expect((await f.wl(['log', slug])).out).toContain(before)
})

it('tells a run built by hand without a cost', async () => {
  const f = recorded()
  f.add(slug, 0, { type: 'plan.started', slug, idea: 'Trim names' }, ...committed, opened)
  const { out } = await f.wl(['log', slug])
  expect(story(out)).toEqual([
    'Plan started: Trim names',
    'Spec approved',
    'Build started on fix/titles',
    'Check 1 passed',
    'Committed aabbccd',
    'Pull request opened: https://github.com/example/fixture/pull/7',
  ])
  expect(out).not.toMatch(/token|turn/i)
})

it('tells every recorded event of earlier versions without what they lack', () => {
  const events = readFileSync('test/fixtures/events/recorded.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as RunEvent)
  const entries = tell(events, { slug, all: true })
  expect(entries.length).toBeGreaterThan(35)
  for (const { text, details = [], type } of entries)
    expect([text, ...details].join('\n'), type).not.toMatch(/undefined|null|NaN|\[object|: *$/)
  expect(entries.find(({ type }) => type === 'plan.approved')?.text).toBe('Spec approved')
})

it('names what a failed check, a stop and a decision were about', () => {
  const f = recorded()
  f.add(slug, 0, taken(slug))
  const base = JSON.parse(f.log(slug)) as RunEvent
  const told = (event: NewEvent) =>
    tell([{ ...base, ...event } as RunEvent], { slug, all: false })[0]?.text
  expect(
    told({
      type: 'check.recorded',
      attempt: 2,
      passed: false,
      tree: 'b',
      checks: [{ name: 'test', passed: false }],
    }),
  ).toBe('Check 2 failed: test')
  expect(told(stop('limit', 'The daily token limit is spent.'))).toBe(
    'Stopped by a limit: The daily token limit is spent.',
  )
  expect(told({ type: 'plan.approved', hash: 'a', by: 'person', heard: 'unknown' })).toBe(
    'Spec approved by the person, without a check that they spoke',
  )
})

it('refuses an unknown slug, a wrong date and two slugs', async () => {
  const f = recorded()
  expect(await f.wl(['log', 'absent'])).toMatchObject({
    code: 3,
    err: expect.stringContaining('No work named absent here.'),
  })
  expect(await f.wl(['log', '--since', 'soon'])).toMatchObject({ code: 2 })
  expect(await f.wl(['log', 'one', 'two'])).toMatchObject({ code: 2 })
})

it('names the wl that started each turn, and says when its record does not', async () => {
  const f = recorded()
  const start = { type: 'headless.turn-started', step: 'plan' } as const
  const reserved = { tokens: 1000, seconds: 60 }
  f.add(slug, 0, taken(slug), started, turn('plan'), { ...start, reserved }, turn('plan'))
  // An earlier wl started this one, and the one of now only recorded how it ended.
  f.add(slug, 5, { ...start, reserved, wl: '0.0.1' }, turn('plan'))
  const { entries } = JSON.parse((await f.wl(['log', slug, '--json'])).out)
  const turns = entries.filter(({ type }: { type: string }) => type === 'headless.turn')
  expect(turns.map(({ wl }: { wl: string | null }) => wl)).toEqual([null, VERSION, '0.0.1'])
  const { out } = await f.wl(['log', slug])
  for (const words of [UNKNOWN, `It ran with wl ${VERSION}.`, 'It ran with wl 0.0.1.'])
    expect(out).toContain(words)
})
