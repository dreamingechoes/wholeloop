// The watch takes work between passes, parks a question and resumes it with the recorded answer.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION, QUEUE, watchQueue } from '../../measure/smoke/factory.js'
import { readFactory } from '../../src/state/factory.js'
import { withLocationEnv } from '../../src/state/location.js'
import { VERSION } from '../../src/version.js'
import { specPath } from '../../src/workspace/paths.js'
import { watchFixture } from './watch-fixture.js'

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

it.concurrent('takes an item added between passes, finishes active turns and keeps to the daily runs', async () => {
  const f = watchFixture()
  const queue = await configureFactory(f, [])
  await f.scripted(...grant)
  const result = await f.watch([() => writeFileSync(queue, JSON.stringify([secondTask]))], {
    args: ['--interval', '0.5'],
    during: f.stop,
  })
  expect(result.code, result.text).toBe(0)
  expect(result.report.factory).toMatchObject({
    phase: 'stopped',
    reason: 'requested',
    watch: { interval: 0.5, pass: 2, active: [] },
  })
  // The stop arrived during the plan turn, which still reached the policy's endpoint.
  expect(result.report.items).toEqual([expect.objectContaining({ id: '32', endpoint: 'planned' })])
  expect(result.report.escalations).toBeUndefined()
  const log = join(f.store, 'watch-logs')
  const events = readFileSync(join(log, readdirSync(log)[0] ?? ''), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(events.map(({ type }) => type)).toEqual([
    'factory.watch-started',
    'factory.passed',
    'factory.passed',
    'factory.watch-ended',
  ])
  expect(events[0]).toMatchObject({ wl: VERSION })
  expect(events[2]).toMatchObject({ pass: 2, queued: 1, answered: 0 })
  expect(f.sent()).toEqual([])

  // One run of the day is used. Both plan turns wait for each other, so they end only together.
  await f.scripted(...grant, '--runs', '3')
  const item = (number: number) => ({
    ...firstTask,
    number,
    url: `https://github.com/example/fixture/issues/${number}`,
  })
  writeFileSync(queue, JSON.stringify([item(41), item(42), item(43)]))
  writeFileSync(f.log, '')
  f.env.WHOLELOOP_TEST_RUN_WAVE = '2'
  let waiting = ''
  const parallel = await f.watch(
    [
      async () => {
        waiting = JSON.parse(await f.scripted('status', '--json')).factory.watch.waiting
        await f.stop()
      },
    ],
    { args: ['--parallel', '2'] },
  )
  expect(waiting).toMatch(/^The daily run limit is 3\. Work resumes at .+T00:00:00\.000Z\.$/)
  expect(parallel.report.items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual([
    'planned',
    'planned',
  ])
})

it.concurrent('parks a question, gives its slot to the next item and resumes with the answer', async () => {
  const f = watchFixture()
  await configureFactory(f, [OPEN_QUESTION, firstTask])
  await f.notifier()
  await f.scripted(...grant)
  const text = 'Which character should mark a shortened title?'
  const until = async (done: () => boolean) => {
    const limit = Date.now() + 15_000
    while (!done() && Date.now() < limit) await new Promise((resolve) => setTimeout(resolve, 20))
  }
  let report: Awaited<ReturnType<typeof f.watch>>['report']
  // The smoke's own runner answers and stops here, over a watch whose passes the clock scripts.
  const { actions, meantime, shell } = await watchQueue(
    {
      ...f,
      async command(args) {
        if (!args.includes('--watch')) return f.command(args)
        const result = await f.watch([
          // The notification of the question can still be recorded after its answer.
          () =>
            until(() =>
              f.events(f.runFor('32').slug).some(({ type }) => type === 'factory.answered'),
            ),
          () => until(() => readFactory(f.store, f.project)?.phase === 'stopping'),
        ])
        report = result.report
        return { code: result.code, output: result.text }
      },
    },
    [],
    5,
    async (slug) => {
      // One slot: the next item could only start in this pass because the question gave it back.
      const status = JSON.parse(await f.scripted('status', '--json'))
      expect(status.factory.watch).toMatchObject({ pass: 1 })
      expect(f.runFor('31').headless).toBeTruthy()
      const shown = await f.scripted('status')
      expect(shown).toMatch(/Watching since .+, every 5 minutes\. Pass 1, next at /)
      expect(shown).toMatch(
        new RegExp(
          `^Waiting for your answer or decision\\n {2}${slug} +planning +${text.replace('?', '\\?')} Next: wl answer ${slug} "<answer>" \\(for \\d+[sm], \\d+[sm] and .+ output tokens in 1 turn\\)`,
        ),
      )
      f.env.OPENCODE_SESSION_ID = 'fixture-parent'
      const refused = await f.command(['answer', slug, 'Use an ellipsis.', '--json'])
      delete f.env.OPENCODE_SESSION_ID
      expect(refused).toMatchObject({ code: 3 })
      expect(refused.output).toContain('your own terminal')
      const answered = await f.command(['answer', slug, 'Use an ellipsis.', '--json'])
      expect(JSON.parse(answered.output), answered.output).toMatchObject({
        slug,
        question: text,
        watching: true,
        next: expect.stringContaining('at its next pass, at '),
      })
      // Recording the answer runs no turn. The plan turn that asked is still the only one.
      expect(f.runFor('32').headless?.turns).toHaveLength(1)
      expect(f.events(slug).at(-1)?.type).toBe('factory.answered')
      return ['Answered.']
    },
  )
  const { slug } = f.runFor('32')
  expect(shell.code, shell.output).toBe(0)
  expect(meantime).toBe(true)
  expect(actions).toEqual([
    `Parked ${slug} (question): ${text}`,
    'Answered.',
    expect.stringMatching(/ reached its endpoint at .+ The answered run resumed at /),
  ])
  expect(report.items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual([
    'planned',
    'planned',
  ])
  expect(report.escalations).toEqual([
    expect.objectContaining({
      slug,
      kind: 'question',
      sends: 1,
      notification: 'sent',
      ended: { at: expect.any(String), how: 'answered' },
    }),
  ])
  expect(f.sent()).toEqual([
    {
      WHOLELOOP_NOTIFY_SLUG: slug,
      WHOLELOOP_NOTIFY_KIND: 'question',
      WHOLELOOP_NOTIFY_TEXT: text,
      WHOLELOOP_NOTIFY_NEXT: `wl answer ${slug} "<answer>"`,
      WHOLELOOP_NOTIFY_URL: OPEN_QUESTION.url,
    },
  ])
  expect(f.events(slug).map(({ type }) => type)).toEqual(
    expect.arrayContaining([
      'factory.escalated',
      'factory.notified',
      'factory.answered',
      'factory.resumed',
      'headless.replied',
    ]),
  )
  expect(
    readFileSync(
      withLocationEnv(f.env, () => specPath(f.project, slug)),
      'utf8',
    ),
  ).toContain('Use an ellipsis.')
  expect(await f.scripted('factory', 'report')).toMatch(/- .+ \(question\): waited \d+s, answered/)
})
