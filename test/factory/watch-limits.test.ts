// Allowances, the policy, notifications and refused answers, over days only the scripted clock passes.
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { configureFactory, QUEUE, scriptedAnswer } from '../../measure/smoke/factory.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { nextUtcDay } from '../../src/shared/clock.js'
import { appendEvent, writeRepositoryState } from '../../src/state/store.js'
import { watchFixture } from './watch-fixture.js'

const DAY = 86_400_000
const [firstTask, secondTask] = QUEUE
const grant = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec',
  '--until',
  'planned',
  '--hours',
  '0.5,1',
]

// Only the first case takes a client turn, so they share one fixture. Each parks a run of its own.
describe('a watch over parked runs', () => {
  let f: ReturnType<typeof watchFixture>
  beforeAll(async () => {
    f = watchFixture()
    await configureFactory(f, [secondTask])
  })

  it('waits for the next UTC day once the allowance is spent, then takes work', async () => {
    await f.scripted(...grant, '--runs', '1')
    // The clock starts a day back, so the client's own records of the second day match real time.
    const start = Date.now() - DAY
    const at = new Date(start)
    const id = 'earlier-work-fixture'
    const add = (event: Parameters<typeof appendEvent>[3]) =>
      appendEvent(f.store, id, f.project, event, at)
    add({ type: 'plan.started', slug: 'earlier-work', workType: 'fix', idea: 'Earlier work' })
    add({ type: 'headless.started', client: 'opencode', model: null })
    add({
      type: 'headless.turn',
      turn: { step: 'plan', at: at.toISOString(), seconds: 1, tokens: 4, recorded: [] },
    })
    const midnight = nextUtcDay(start)
    let shown = ''
    const result = await f.watch(
      [
        async () => {
          shown = await f.scripted('status')
          expect(f.sent()).toEqual([])
        },
        f.stop,
      ],
      { start, args: ['--interval', '1440'] },
    )
    expect(result.waits[0]).toBe(midnight)
    expect(shown).toContain(
      `The daily run limit is 1. Work resumes at ${new Date(midnight).toISOString()}.`,
    )
    expect(result.report.factory).toMatchObject({ reason: 'requested', watch: { pass: 2 } })
    expect(result.report.items).toEqual([
      expect.objectContaining({ id: '32', endpoint: 'planned' }),
    ])
  })

  it('takes the next item in the same day after a turn it could not measure', async () => {
    const f = watchFixture()
    await configureFactory(f, [firstTask, secondTask])
    await f.scripted(...grant, '--runs', '3', '--tokens', '500,1200')
    Object.assign(f.env, {
      WHOLELOOP_TEST_RUN_MODE: 'permission',
      WHOLELOOP_TEST_RUN_USAGE: 'never',
    })
    const { report } = await f.watch([f.stop], { args: ['--parallel', '1'] })
    expect(report.items.map(({ cost }: { cost: { tokens: number } }) => cost.tokens)).toEqual([
      500, 500,
    ])
  })

  it.each(['expired', 'revoked', 'binding'] as const)(
    'ends on a policy or queue change: %s',
    async (kind) => {
      await f.scripted(...grant)
      const result = await f.watch(
        [
          () => {
            if (kind === 'revoked') return f.scripted('policy', 'revoke')
            if (kind === 'binding')
              return f.scripted('config', 'bind', 'tasks.queue', 'command', 'printf "[]"')
            return writeRepositoryState(f.store, 'policy', f.project, {
              ...storedPolicy(f.store, f.project),
              expiresAt: new Date(Date.now() + 1000).toISOString(),
            })
          },
        ],
        { args: ['--interval', '30'] },
      )
      expect(result.code, result.text).toBe(0)
      expect(result.report.factory).toMatchObject({
        phase: 'stopped',
        reason: kind === 'binding' ? 'queue' : 'policy',
        message: expect.stringContaining(kind === 'binding' ? 'binding changed' : kind),
      })
    },
  )

  it('retries a failing notification at later passes, three times in all', async () => {
    await f.scripted('config', 'set', 'queue-authors', 'anyone')
    await f.scripted(...grant)
    f.env.FIXTURE_API_TOKEN = 'fixture-value-to-hide'
    const slug = 'shorten-titles'
    const id = f.parked(firstTask, slug)
    // The client can quote its environment. The known value is replaced before anything is recorded.
    appendEvent(f.store, id, f.project, {
      type: 'factory.stopped',
      stop: {
        reason: 'client',
        message: 'The client rejected fixture-value-to-hide.',
        next: 'Review the client error.',
      },
    })
    // Work the person already took over by hand needs no reminder.
    f.parked(secondTask, 'taken-over')
    await f.command(['plan', 'check', 'taken-over'])
    const counts: number[] = []
    const count = () => counts.push(f.sent().length)
    const result = await f.watch([
      // Nothing is bound during the first pass, so nothing is sent.
      async () => {
        count()
        await f.notifier(1)
      },
      count,
      count,
      count,
      count,
      f.stop,
    ])
    expect(counts).toEqual([0, 1, 2, 3, 3])
    expect(f.sent()).toHaveLength(3)
    expect(f.sent()[0]).toMatchObject({
      WHOLELOOP_NOTIFY_KIND: 'refusal',
      WHOLELOOP_NOTIFY_TEXT: 'The client rejected <hidden>.',
    })
    expect(result.report.escalations).toEqual([
      expect.objectContaining({ slug, sends: 3, notification: 'failed' }),
    ])
    expect(await f.scripted('factory', 'report')).toContain('notification failed 3 time(s)')
    expect(await f.scripted('status')).not.toMatch(/Waiting for your(.|\n)+taken-over/)
  })

  it('refuses an answer to a changed step and asks again with the reason', async () => {
    const slug = 'pad-titles'
    f.parked(firstTask, slug)
    await f.notifier()
    const earlier = f.sent().length
    const turns = readFileSync(f.log, 'utf8')
    const result = await f.watch([
      async () => {
        await f.scripted('answer', slug, 'Use an ellipsis.')
        // The person goes on by hand before the next pass, so the question no longer stands.
        await f.command(['plan', 'check', slug])
      },
      f.stop,
    ])
    expect(result.report.escalations).toEqual([
      expect.objectContaining({
        kind: 'question',
        ended: { at: expect.any(String), how: 'answer refused' },
      }),
      expect.objectContaining({
        kind: 'refusal',
        message: expect.stringMatching(/^Your answer was not used\. There is no unchanged step/),
        next: `Continue from the recorded state with wl run ${slug}.`,
      }),
    ])
    expect(
      f
        .sent()
        .slice(earlier)
        .map(({ WHOLELOOP_NOTIFY_KIND }) => WHOLELOOP_NOTIFY_KIND),
    ).toEqual(['question', 'refusal'])
    expect(readFileSync(f.log, 'utf8')).toBe(turns)
  })

  it('has the smoke say when the terminal guard refused its scripted answer', async () => {
    f.parked(secondTask, 'normalize-titles')
    f.env.OPENCODE_SESSION_ID = 'fixture-parent'
    try {
      expect(await scriptedAnswer(f, 'normalize-titles')).toEqual([
        expect.stringContaining("was refused outside the person's own terminal"),
        expect.stringContaining('The script recorded its answer in the fixture store'),
      ])
    } finally {
      delete f.env.OPENCODE_SESSION_ID
    }
    expect(f.events('normalize-titles').at(-1)).toMatchObject({ type: 'factory.answered' })
  })
})
