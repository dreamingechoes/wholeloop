// A person decides from the page about a change that stopped, so each part has to be true or be named
// as missing, and nothing of their machine may be in it (#687).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import type { NewEvent } from '../../src/state/events.js'
import { placeIn } from '../../src/view/where.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { started, stop, turn } from '../log/log-fixture.js'
import { RUN, recordChange, SLUG, terminal } from './proof-fixture.js'
import {
  askOf,
  asks,
  attempt,
  FIRST,
  forget,
  keep,
  plan,
  recordStop,
  removeOutput,
  SECRET,
  start,
  stopping,
} from './stopped-fixture.js'

const texts = (can: { text: string }[] = []) => can.map(({ text }) => text)
const commandOf = (ask: Awaited<ReturnType<typeof askOf>>, text: string) =>
  ask.can?.find((one) => one.text === text)?.command ?? ''

describe('a change that stopped', () => {
  it('for a criterion shows the test, the attempt before, its lines and what is left', async () => {
    const f = stopping()
    recordStop(f, [...start(f), attempt(f, 1), attempt(f, 2), attempt(f, 3)])
    keep(f, 3, RUN)
    const ask = await askOf(f)
    expect(ask.reason).toEqual({
      ...{ kind: 'criterion', state: 'not met', text: FIRST },
      now: 'test "keeps the first" failed in test',
      check: 'test "keeps the first"',
      attempt: { number: 3, of: 3 },
      lines: [
        '✖ keeps the first',
        'AssertionError: expected 12, 14 and got 14',
        'with the token <hidden>',
        'at test (src/new.test.js:1:1)',
        'at total (src/products.js:45:3)',
      ],
    })
    expect(ask.before).toBe('The attempt before failed too, for the same reason.')
    expect(ask.where).toMatchObject({ file: 'src/products.js', line: 45, cut: true })
    expect(ask.where?.lines).toHaveLength(40)
    expect(ask.where?.lines).toContainEqual({
      ...{ line: 45, mark: 'added', text: `const old45 = 45 + 0 // ~/<hidden>` },
    })
    expect(ask.left).toEqual(['No attempts of 3'])
    expect(texts(ask.can)).toEqual(['Let it try again', 'Read the plan', 'Leave it'])
    expect(ask.others).toBeUndefined()
    expect(ask.unknown).toBeUndefined()
  })

  it('for a check that cannot run says that nothing is known about the change', async () => {
    const f = stopping()
    recordStop(f, [
      ...start(f),
      {
        type: 'check.baseline',
        ...{ commit: f.base, tree: f.tree, passed: true },
        checks: [{ name: 'test', command: 'npm test', passed: true, location: 'package.json' }],
      },
      started,
      turn('build'),
      {
        type: 'check.unable',
        checks: [{ name: 'test', reason: 'the command node-nine was not found' }],
      },
      stop(
        'refused',
        'The checks could not run: test, because the command node-nine was not found.',
        `Install what is missing or correct the command, then continue with wl run ${SLUG}.`,
        'build',
      ),
    ])
    const ask = await askOf(f)
    expect(ask.reason).toMatchObject({
      ...{ kind: 'cannot run', state: 'could not run', text: 'The check test could not run.' },
      now: 'the command node-nine was not found.',
    })
    expect(ask.before).toBe('It ran before the change.')
    expect(ask.where).toBeUndefined()
    expect(ask.left).toEqual([
      '3 attempts of 3',
      'There is no policy, so nothing goes on without you.',
    ])
    expect(texts(ask.can)).toEqual(['Go on', 'Leave it'])
  })

  it('for a finding shows the line that it names, and the others below', async () => {
    const f = stopping()
    const finding = (line: number, note: string) => ({
      ...{ file: 'src/products.js', line, note, level: 'serious' as const },
      angle: 'correctness',
    })
    const round = (number: number, notes: string[], stopped?: 'rounds') =>
      ({
        type: 'build.reviewed',
        result: {
          ...{ review: `read-${number}`, round: number, passed: false, tree: f.tree, base: f.base },
          scores: [
            {
              ...{ angle: 'correctness', score: 4, minimum: 8 },
              ...{ client: 'opencode', model: 'fixture/reader' },
            },
          ],
          ...{ findings: notes.map((note, index) => finding(30 + index, note)), aside: [] },
          ...(stopped ? { stopped } : {}),
        },
      }) as NewEvent
    const [first, second, building] = start(f)
    recordStop(f, [
      ...([first, second] as NewEvent[]),
      {
        ...(building as NewEvent),
        gate: {
          ...{ minimum: 8, from: 'repository', rounds: 2 },
          angles: [{ angle: 'correctness', minimum: 8 }],
        },
      } as NewEvent,
      started,
      turn('build'),
      attempt(f, 1, { passed: true, checks: [{ name: 'test', passed: true }], criteria: [] }),
      round(1, ['The order changes here.']),
      round(2, ['The order changes here.', 'A name says little.'], 'rounds'),
      {
        type: 'headless.stopped',
        stop: {
          ...{ reason: 'person', step: 'build', held: true },
          message: 'The review used its 2 rounds, and 2 findings are still open.',
          next: `Look at it with wl review show ${SLUG}.`,
        },
      },
    ])
    const ask = await askOf(f)
    expect(ask.reason).toMatchObject({
      ...{ kind: 'finding', state: 'to correct', text: 'The order changes here.' },
      now: 'correctness gives 4 of 10, and needs 8.',
    })
    expect(ask.before).toBe('The round before said it too.')
    expect(ask.where).toMatchObject({ file: 'src/products.js', line: 30 })
    expect(ask.others).toEqual(['src/products.js:31: A name says little.'])
    expect(ask.left?.[1]).toBe('No review rounds of 2')
    expect(texts(ask.can)).toEqual([
      ...['Give it more rounds', 'Go on with what is open', 'Leave it', 'Look further'],
    ])
  })

  it('for a question has no line to show, and says so', async () => {
    const f = stopping()
    const events = [
      plan,
      started,
      turn('plan'),
      stop('person', 'Which one stays?', `wl run ${SLUG} --reply "<answer>"`),
    ]
    recordStop(f, events)
    const ask = await askOf(f)
    expect(ask.reason).toEqual({ kind: 'question', state: 'asks you', text: 'Which one stays?' })
    expect(ask.where ?? ask.files ?? ask.before).toBeUndefined()
    expect(ask.unknown).toEqual(['It has no change yet, so there are no lines to show.'])
    expect(texts(ask.can)).toEqual(['Answer it', 'Leave it'])
  })

  it('for a limit says what the policy still allows, and when it is counted again', async () => {
    const f = stopping()
    const bin = tempDir()
    writeExecutable(join(bin, 'ps'), LOGIN)
    const own = { ...f.env, PATH: `${bin}:${isolatedClientEnv().PATH}` }
    const granted = await terminal(f)(
      [
        ...[
          'policy',
          'grant',
          '--without-walls',
          '--until',
          'built',
          '--points',
          'spec,result',
          '--runs',
          '4',
        ],
        ...['--tokens', '120000,400000', '--hours', '3,8', '--paths', 'src/products.js'],
      ],
      own,
    )
    expect(granted.code, `${granted.out}${granted.err}`).toBe(0)
    recordStop(f, [
      ...start(f),
      started,
      turn('build', { tokens: 118_000, seconds: 3600 }),
      attempt(f, 1, { passed: true, checks: [{ name: 'test', passed: true }], criteria: [] }),
      stop(
        'limit',
        'The run reached its 120000 output token limit.',
        'Raise the limit from your terminal with wl policy grant, then resume.',
        'build',
      ),
    ])
    const ask = await askOf(f)
    expect(ask.reason).toMatchObject({ kind: 'limit', state: 'used up' })
    expect(ask.files).toEqual(['src/new.test.js', 'src/products.js'])
    expect(ask.unknown).toEqual([
      'Nothing says which lines it is about. The change has these files.',
    ])
    expect(ask.left?.[1]).toBe('This change: 2.0k of 120.0k output tokens, and 2h 0m of 3h 0m')
    expect(ask.left?.[2]).toContain('of 8h 0m. It is counted again at 00:00 UTC')
    expect(texts(ask.can)).toEqual(['Allow more', 'Leave it'])
  })
})

describe('what a part needs and is not there', () => {
  it('is named, and the part is left out', async () => {
    const f = stopping()
    const other = { criteria: [], checks: [{ name: 'lint', passed: false }] }
    recordStop(f, [...start(f, 1), attempt(f, 1, other)])
    keep(f, 1, RUN)
    removeOutput(f, RUN)
    forget(f)
    const ask = await askOf(f)
    expect(ask.reason).toMatchObject({ kind: 'check', state: 'failed', check: 'lint' })
    expect(ask.before ?? ask.where ?? ask.files).toBeUndefined()
    expect(ask.unknown).toEqual([
      'What the check printed was not kept.',
      'Nothing says how it was before.',
      'The repository does not have those files any more, so its lines are not shown.',
    ])
  })

  it('is not looked for in what its base brought later', async () => {
    const f = stopping()
    const merge: NewEvent = { type: 'build.updating', base: f.tree, conflicts: [] }
    recordStop(f, [...start(f, 1), merge, attempt(f, 1)])
    keep(f, 1, RUN)
    const ask = await askOf(f)
    expect(ask).toMatchObject({ files: [] })
    expect(ask.unknown).toContainEqual(expect.stringContaining('The change has no file yet.'))
  })

  it('takes no output of another attempt for this one', async () => {
    const f = stopping()
    recordStop(f, [...start(f, 2), attempt(f, 1), attempt(f, 2)])
    keep(f, 1, RUN)
    expect((await askOf(f)).reason?.lines).toBeUndefined()
  })
})

it('has no secret and no folder of the person in the page', async () => {
  const f = stopping()
  recordStop(f, [
    ...start(f),
    ...[1, 2, 3].map((number) => attempt(f, number)),
    asks(`Is ${f.env.HOME}/notes.txt right with ${SECRET}?`),
  ])
  keep(f, 3, RUN)
  expect((await terminal(f)(['view', '--no-open'], f.env)).code).toBe(0)
  const page = readFileSync(join(f.store, 'view', 'index.html'), 'utf8')
  expect(page).toContain('~/notes.txt')
  expect(page).not.toContain(SECRET)
  expect(page).not.toContain(f.env.HOME)
})

describe('a command of the page', () => {
  const blocked = (f: ReturnType<typeof stopping>) => [
    ...start(f),
    ...[1, 2, 3].map((number) => attempt(f, number)),
  ]
  /** As a shell would give it to wl. */
  const typed = (command: string) =>
    [...command.slice(3).matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(
      ([, single, double, word]) => single ?? double ?? word ?? '',
    )

  it('acts on its own project from the folder of another one with the same work', async () => {
    const f = stopping()
    recordStop(f, blocked(f))
    const other = { ...stopping(), store: f.store }
    recordChange(other, blocked(other), null, `${SLUG}-d4e5f6`)
    const command = commandOf(await askOf(f), 'Leave it').replace('<why>', 'Not now')
    const { code, out, err } = await terminal(other)(typed(command), f.env)
    expect(code, `${out}${err}`).toBe(0)
    const phases = async (from: ReturnType<typeof stopping>) =>
      JSON.parse((await terminal(from)(['status', '--json'], f.env)).out).runs.map(
        ({ phase }: { phase: string }) => phase,
      )
    expect(await phases(f)).toEqual(['dropped'])
    expect(await phases(other)).toEqual(['blocked'])
  })

  it('does nothing once the change went on, and says why', async () => {
    const f = stopping()
    recordStop(f, blocked(f))
    const command = commandOf(await askOf(f), 'Leave it')
    recordChange(f, [{ type: 'build.reopened', limit: 5 }], null)
    const before = readFileSync(join(f.store, 'runs', RUN, 'events.jsonl'), 'utf8')
    const { code, err } = await terminal(f)(typed(command), f.env)
    expect(code).toBe(3)
    expect(err).toContain(`${SLUG} went on after this command was copied, so nothing was done.`)
    expect(err).toContain(`wl view ${SLUG}`)
    expect(readFileSync(join(f.store, 'runs', RUN, 'events.jsonl'), 'utf8')).toBe(before)
  })

  it('still works after wl only told somebody about it', async () => {
    const f = stopping()
    recordStop(f, blocked(f))
    const before = commandOf(await askOf(f), 'Leave it')
    recordChange(f, [{ type: 'factory.commented', state: 'sent' }], null)
    expect(commandOf(await askOf(f), 'Leave it')).toBe(before)
  })
})

it.each([
  ['src/a.js:18:4', { file: 'src/a.js', line: 18 }],
  ['in src/a.js(7,2): error', { file: 'src/a.js', line: 7 }],
  ['File "src/a.js", line 9', { file: 'src/a.js', line: 9 }],
  ['see src/a.js', { file: 'src/a.js' }],
  ['at other-src/a.js:3', null],
  ['src/a.json:3', null],
  ['src/long/a.js:2 then src/a.js:1', { file: 'src/long/a.js', line: 2 }],
  ['nothing', null],
])('finds the place in %j', (text, place) => {
  expect(placeIn(text, ['src/a.js', 'src/long/a.js'])).toEqual(place)
})
