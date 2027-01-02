// The board of a launch comes from the approved plan, and only the person creates it (#496).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { targetLine } from '../../src/metrics/value.js'
import { appendEvent } from '../../src/state/store.js'
import { NAME as SCOPED, scoped, whole } from '../helpers/scopes.js'
import { fixture, NAME, plan, ROWS } from './fixture.js'

const boardIn = (out: string) => JSON.parse(out).board
const URL = 'https://boards.invalid/7'

describe('the preview', () => {
  it('shows the approved measures with their labels, and creates nothing', async () => {
    const f = await fixture()
    const { code, out } = await f.board()
    expect(code).toBe(0)
    expect(out).toBe(`Launch newsletter
Readers can follow new posts by email.

Adoption
  signup-rate   baseline 2.1% (measured)        target up 20% (2.52%)   over 7 days
  return-rate   baseline none by construction   target at least 10%     over 30 days

Guardrails
  page-weight        baseline 310 kB (declared)   target at most baseline +10% (341 kB)   over one day
  support-requests   baseline not instrumented    target at most 5                        over 7 days    read by a person

Marks
  next   10%

Decisions
  D+7, D+30 after full exposure

Goes to: board.md beside the plan
Next: show this to the person and ask whether to create it. When they agree, run wl learn ${NAME} --board --create.`)
    expect(existsSync(f.file('board.md'))).toBe(false)
    expect(f.state().board).toBeUndefined()
  })

  it('shows the steps that were applied, a rollback, and what the next one waits for', async () => {
    const f = await fixture()
    f.apply(10, '2027-01-11T10:00:00.000Z')
    expect((await f.board()).out).toContain(
      'Marks\n  2027-01-11   10%\n  next         100%, when signup-rate holds for 3 days\n',
    )
    f.apply(100, '2027-01-14T10:00:00.000Z')
    expect((await f.board()).out).toContain('2027-01-14   100%\n\nDecisions')
    f.apply(0, '2027-01-15T10:00:00.000Z')
    expect((await f.board()).out).toContain('2027-01-15   0%, rolled back\n  next         10%\n')
  })

  it('takes a baseline that was read, and the last value that a person gave', async () => {
    const f = await fixture()
    const record = (metric: string, when: 'baseline' | 'current', value: number, by: string) =>
      appendEvent(
        f.store,
        f.state().id,
        f.repo,
        {
          type: 'metric.read',
          report: {
            metric,
            target: 'at most 5',
            when,
            value,
            state: 'value',
            channel: by === 'person' ? 'person' : 'command',
            evidence: by === 'person' ? 'declared by the person' : 'observed',
            baseline: { value, unit: '%', provenance: 'measured 2026-12-20 · command' },
            change: null,
            met: null,
          },
        },
        new Date('2026-12-20T10:00:00.000Z'),
      )
    // A reading belongs to the definition that was pinned before it.
    await f.done(['config', 'bind', 'metric.signup-rate', 'command', 'echo 3%'])
    await f.done(['learn', NAME, '--baseline'])
    record('support-requests', 'current', 4, 'person')
    const { metrics } = boardIn((await f.board('--json')).out)
    expect(metrics[0]).toMatchObject({
      baseline: { value: 3, unit: '%', label: 'measured' },
      target: { text: 'up 20%', value: 3.6, unit: '%', limit: 'at least' },
      source: 'metric.signup-rate',
    })
    expect(metrics[0].reader).toBeUndefined()
    expect(metrics[3]).toMatchObject({
      baseline: { value: null, label: 'not instrumented' },
      target: { value: 5, limit: 'at most' },
      reader: 'a person',
      reading: { value: 4, on: '2026-12-20' },
    })
  })

  it('never shows the command that reads a metric or proves a step', async () => {
    const f = await fixture()
    f.apply(10, '2027-01-11T10:00:00.000Z')
    const shown = [(await f.board()).out, JSON.stringify(boardIn((await f.board('--json')).out))]
    await f.board()
    await f.board('--create')
    for (const text of [...shown, f.read('board.md'), f.read('board.json')])
      expect(text).not.toMatch(/internal|10\.0\.0\.7/)
  })

  it.each([
    ['up 20%', { value: 2.1, unit: '%' }, { limit: 'at least', value: 2.52, unit: '%' }],
    ['down 10%', { value: -10 }, { limit: 'at most', value: -11 }],
    [
      'at least baseline -5%',
      { value: 200, unit: 'ms' },
      { limit: 'at least', value: 190, unit: 'ms' },
    ],
    ['over baseline +5%', { value: 100 }, { limit: 'at most', value: 105 }],
    ['at most 340 kB', null, { limit: 'at most', value: 340, unit: 'kB' }],
    ['up 20%', { value: null }, { limit: 'at least', value: null }],
    ['as good as possible', { value: 1 }, null],
  ])('puts the line of %s from %j', (text, baseline, line) => {
    expect(targetLine(text, baseline)).toEqual(line)
  })
})

describe('the plan that a board comes from', () => {
  it('is the one of each scope', async () => {
    const f = await scoped()
    const refused = await f.wl('learn', SCOPED, '--board')
    expect(refused).toMatchObject({ code: 3 })
    expect(refused.err).toContain('released in scopes')
    const signup = boardIn((await f.wl('learn', 'email-signup', '--board', '--json')).out)
    expect(signup.metrics.map(({ metric }: { metric: string }) => metric)).toEqual([
      'signup-rate',
      'form-errors',
    ])
    expect(signup.flag).toBe('flag.email-signup')
    const digest = boardIn((await f.wl('learn', 'weekly-digest', '--board', '--json')).out)
    expect(digest).toMatchObject({ flag: 'flag.weekly-digest', next: { exposure: 25 } })
  })

  it('is the initiative for its slices', async () => {
    const f = await whole()
    await f.start('signup-form')
    const slice = await f.wl('learn', 'signup-form', '--board')
    expect(slice.code).toBe(3)
    expect(slice.err).toContain(`wl learn ${SCOPED} --board`)
    expect(boardIn((await f.wl('learn', SCOPED, '--board', '--json')).out).metrics).toHaveLength(3)
  })

  it('has to be approved, and has to measure something', async () => {
    const f = await fixture()
    await f.done(['plan', 'start', 'one-change', 'Change one thing'])
    const early = await f.wl(['learn', 'one-change', '--board'])
    expect(early.code).toBe(3)
    expect(early.err).toContain('not approved yet')
    await f.approve(plan().replace(/## Measurement plan[\s\S]+?(?=## Rollout)/, ''))
    const none = await f.board()
    expect(none.code).toBe(3)
    expect(none.err).toContain('has no Measurement plan')
  })
})

describe('creating it', () => {
  it('needs the preview, and refuses when the plan, a baseline or the destination changed', async () => {
    const f = await fixture()
    await f.bind('command', `echo ${URL}`)
    const unseen = await f.board('--create')
    expect(unseen.code).toBe(3)
    expect(unseen.out).toContain('the person has not seen the board yet')
    const changes: [string, () => Promise<unknown>][] = [
      ['the plan', () => f.approve(plan(ROWS.slice(1)))],
      ['a baseline', () => f.approve(plan(ROWS.map((row) => row.replace('310 kB', '320 kB'))))],
      ['the destination', () => f.bind('command', `echo ${URL}0`)],
    ]
    for (const [name, change] of changes) {
      await f.board()
      await change()
      const refused = await f.board('--create')
      expect(refused.code, name).toBe(3)
      expect(refused.out).toContain('changed since the board was shown')
    }
    expect(f.boards()).toEqual([])
    expect((await f.board('--create')).code).toBe(0)
    expect(f.state().board).toMatchObject({ url: `${URL}0`, evidence: 'observed' })
  })

  it('waits for the answer of the person, and refuses a headless turn', async () => {
    const f = await fixture()
    await f.bind('command', `echo ${URL}`)
    await f.done(['policy', 'grant', '--without-walls'])
    const before = f.said(Date.now() - 1000)
    await f.wl(['learn', NAME, '--board'], before)
    const { id } = f.state()
    appendEvent(f.store, id, f.repo, { type: 'headless.started', client: 'claude', model: null })
    const headless = await f.wl(['learn', NAME, '--board', '--create'], {
      WHOLELOOP_HEADLESS: id,
      WHOLELOOP_HEADLESS_STEP: 'build',
    })
    expect(headless.code).toBe(3)
    expect(headless.err).toContain('Only the person decides to create or update a board')
    const early = await f.wl(['learn', NAME, '--board', '--create'], before)
    expect(early.code).toBe(3)
    expect(early.err).toContain('The person has not answered since they were asked')
    expect(f.boards()).toEqual([])
    const after = f.said(Date.now() + 1000)
    expect((await f.wl(['learn', NAME, '--board', '--create'], after)).code).toBe(0)
    expect(f.boards()).toMatchObject([{ heard: 'yes', evidence: 'observed' }])
  })

  it('gives a command the board, its address and the same key, also after a failure', async () => {
    const f = await fixture()
    const log = join(f.home, 'log')
    writeFileSync(`${log}.fail`, '')
    await f.bind(
      'command',
      `echo "$WHOLELOOP_BOARD_KEY|$WHOLELOOP_BOARD_URL|$(head -1 "$WHOLELOOP_BOARD_FILE")" >> ${log}; test ! -e ${log}.fail || exit 1; echo saved; echo ${URL}`,
    )
    await f.board()
    const failed = await f.board('--create')
    expect(failed.code).toBe(3)
    expect(failed.err).toContain('It uses the same key')
    expect(f.state().board).toBeUndefined()
    rmSync(`${log}.fail`)
    expect((await f.board('--create')).out).toContain(`Created the board at ${URL} (observed).`)
    f.apply(10, '2027-01-11T10:00:00.000Z')
    expect((await f.board()).out).toContain(`Updates: ${URL}`)
    expect((await f.board('--create')).out).toContain('Updated the board')
    const key = `${f.state().id}:board`
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
      `${key}||# Launch newsletter`,
      `${key}||# Launch newsletter`,
      `${key}|${URL}|# Launch newsletter`,
    ])
    expect(JSON.parse(f.read('board.json')).marks).toHaveLength(1)
    expect(f.read('board.md')).toContain('- 2027-01-11: 10%\n- Next: 100%, when')
    await f.bind('command', 'echo done')
    await f.board()
    expect((await f.board('--create')).err).toContain('did not print a link')
  })

  it.each([
    ['nothing bound', undefined, 'board.md beside the plan'],
    ['a person', ['person', 'the analytics team'], 'for the analytics team'],
    ['a repository skill', ['repository-skill', 'team-board'], 'repository skill team-board'],
  ] as const)(
    'writes the text with %s, and records the address they give',
    async (_, bound, goes) => {
      const f = await fixture()
      if (bound) await f.bind(bound[0], bound[1])
      expect((await f.board()).out).toContain(goes)
      const created = await f.board('--create')
      expect(created.out).toContain('No board was created.')
      expect(f.read('board.md')).toContain(
        '| support-requests | a number, read by a person. Latest: not read yet | not instrumented | at most 5 |',
      )
      expect(f.state().board).toMatchObject({ prepared: { file: f.file('board.md') } })
      expect(f.state().board?.url).toBeUndefined()
      expect((await f.board('--at', 'boards.invalid/7')).code).toBe(2)
      expect((await f.board('--at', URL)).out).toContain('(declared by the person)')
      expect(f.state().board).toMatchObject({ url: URL, evidence: 'declared by the person' })
      expect(f.state().board?.prepared).toBeUndefined()
    },
  )

  it('does not take an address for a board that a command creates', async () => {
    const f = await fixture()
    await f.bind('command', `echo ${URL}`)
    const refused = await f.board('--at', URL)
    expect(refused.code).toBe(3)
    expect(f.boards()).toEqual([])
  })

  it.each([[['--create', '--at', URL]], [['--decision', 'keep']], [['--baseline']]])(
    'takes no other option: %j',
    async (args) => {
      expect((await (await fixture()).board(...args)).code).toBe(2)
    },
  )
})
