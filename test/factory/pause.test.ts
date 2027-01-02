// The factory takes nothing new while the problem is not the task, and goes on by itself after it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { openIntake } from '../../src/factory/pause.js'
import { activePolicy } from '../../src/policy/policy.js'
import { projectStops, untilSolved } from '../../src/run/project-problem.js'
import type { RunEvent } from '../../src/state/events.js'
import { saveFactory } from '../../src/state/factory.js'
import { saveIntake } from '../../src/state/intake.js'
import { withLocationEnv } from '../../src/state/location.js'
import { appendEvent } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { watchFixture } from './watch-fixture.js'

const [first, second] = QUEUE
type Watch = ReturnType<typeof watchFixture>
const grant = ['policy', 'grant', '--without-walls', '--points', 'spec', '--until']

const steps = (f: Watch) =>
  existsSync(f.log)
    ? readFileSync(f.log, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('{"step"'))
        .map((line) => JSON.parse(line) as { step: string; client: string })
    : []
const paused = (f: Watch) => f.sent().filter((told) => told.WHOLELOOP_NOTIFY_SLUG === 'factory')

it.concurrent('waits for a base that fails, and then goes on with the task that met it', async () => {
  const f = watchFixture()
  await configureFactory(f, [first, second])
  await f.notifier()
  await f.scripted(...grant, 'built')
  // Main moves without a change in the checkout, as it does when somebody merges elsewhere.
  const good = f.git('rev-parse', 'main').trim()
  const breaks = () => {
    const work = join(f.project, '..', 'elsewhere')
    f.git('worktree', 'add', '--quiet', '--detach', work, 'main')
    writeFileSync(join(work, 'titles.test.js'), "throw new Error('The base is broken.')\n")
    execFileSync('git', ['commit', '--quiet', '--no-verify', '-am', 'test: break the base'], {
      cwd: work,
    })
    const bad = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim()
    f.git('update-ref', 'refs/heads/main', bad)
  }
  let during = ''
  let report = ''
  let turns = 0
  const result = await f.watch(
    [
      async () => {
        turns = steps(f).length
        during = await f.scripted('status')
        report = await f.scripted('factory', 'report')
      },
      () => {
        // The same problem costs nothing more, and nobody hears of it twice.
        expect(steps(f)).toHaveLength(turns)
        f.git('update-ref', 'refs/heads/main', good)
      },
      f.stop,
    ],
    {
      // The first task passed its look at the base, which breaks while it is planned.
      during: breaks,
    },
  )
  expect(during).toMatch(
    /Nothing new since \S+: node titles\.test\.js fails on main\. It goes on when main/,
  )
  expect(during).toContain('waits for its base to pass its checks')
  expect(report).toContain('fails on main')
  expect(turns).toBe(1)
  expect(result.report.items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual([
    'built',
    'built',
  ])
  expect(paused(f)).toEqual([
    expect.objectContaining({
      WHOLELOOP_NOTIFY_KIND: 'paused',
      WHOLELOOP_NOTIFY_TEXT: expect.stringContaining('fails on main'),
    }),
  ])
  const run = f.runFor('31')
  expect(f.sent()).toHaveLength(1)
  expect(run.attempts).toBe(1)
  expect(f.events(run.slug).filter(({ type }) => type === 'factory.answered')).toEqual([])
})

it.concurrent('takes no task while the guide of a step cannot be used', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.notifier()
  const file = join(f.project, '.wholeloop', 'guides', 'team', 'build.md')
  const write = (text: string) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `---\nabout: For a test\n---\n\n${text}\n`)
    f.git('add', '-A')
    f.git('commit', '--quiet', '--no-verify', '-m', 'docs: write the guide')
  }
  write('Ours.')
  await f.scripted('config', 'set', 'guides', '*=team', '--user')
  write('')
  await f.scripted(...grant, 'built')
  let during = ''
  const result = await f.watch([
    async () => {
      during = await f.scripted('status')
      // The first step reads another guide, but its build would stop at this one.
      expect(steps(f)).toEqual([])
      write('Ours.')
    },
    f.stop,
  ])
  expect(during).toContain('Nothing new since')
  expect(during).toContain('.wholeloop/guides/team/build.md cannot be used: it has no text')
  expect(paused(f)).toHaveLength(1)
  expect(result.report.items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual([
    'built',
  ])
})

it.concurrent('spends no turn on a client without a sign-in, and uses another one that is allowed', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  await f.scripted(...grant, 'planned')
  const out = join(f.project, '..', 'signed-out')
  writeFileSync(out, '')
  f.env.WHOLELOOP_TEST_SIGNED_OUT = out
  const bin = join(f.log, '..')
  writeFileSync(join(bin, 'claude'), readFileSync(join(bin, 'opencode')), { mode: 0o755 })
  const seen: string[] = []
  await f.watch(
    [
      async () => {
        seen.push(await f.scripted('status'))
        expect(steps(f)).toEqual([])
        await f.scripted('config', 'set', 'factory-fallback', 'opencode')
      },
      f.stop,
    ],
    { args: ['--client', 'claude'] },
  )
  expect(seen[0]).toContain('claude has no sign-in that works. Sign in to claude.')
  expect(steps(f).map(({ client }) => client)).toEqual(['opencode'])
})

it.concurrent('goes on by itself when the limit of the account ends', async () => {
  const f = watchFixture()
  await configureFactory(f, [first, second])
  await f.notifier()
  await f.scripted(...grant, 'planned')
  const down = join(f.project, '..', 'limited')
  writeFileSync(down, '')
  Object.assign(f.env, {
    WHOLELOOP_TEST_RUN_MODE: 'client',
    WHOLELOOP_TEST_RUN_DOWN: down,
    WHOLELOOP_TEST_RUN_ERROR: 'You have hit your usage limit.',
  })
  let shown = ''
  const result = await f.watch([
    async () => {
      shown = await f.scripted('status')
    },
    // The run that met the limit is the one that tries again. The other one was never started.
    () => {
      expect(steps(f)).toHaveLength(2)
      rmSync(down)
    },
    f.stop,
  ])
  expect(shown).toContain('opencode reached the limit of its account.')
  expect(shown).toContain('waits for the limit of an account to end')
  expect(result.report.items.map(({ endpoint }: { endpoint: string }) => endpoint)).toEqual([
    'planned',
    'planned',
  ])
  expect(f.sent()).toHaveLength(1)
})

it.concurrent('asks a queue that does not answer later each time', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.notifier()
  const down = join(f.project, '..', 'down')
  writeFileSync(down, '')
  await f.scripted('config', 'bind', 'tasks.queue', 'command', `test ! -e '${down}' && printf '[]'`)
  await f.scripted('config', 'set', 'queue-authors', 'anyone')
  await f.scripted(...grant, 'planned')
  const start = Date.now()
  const shown: string[] = []
  const look = async () => {
    shown.push(await f.scripted('status'))
  }
  const { waits } = await f.watch(
    [look, look, look, look, () => rmSync(down), look, look, look, look, f.stop],
    { start, args: ['--interval', '5'] },
  )
  expect(waits.length).toBeGreaterThan(4)
  expect(shown[0]).not.toContain('Nothing new since')
  expect(shown[1]).toContain('The bound task queue command failed')
  expect(shown[1]).toContain('Nothing new since')
  expect(shown.at(-1)).not.toContain('Nothing new since')
  expect(paused(f)).toHaveLength(1)
})

it('stops the intake after enough tasks in a row with one cause, and not with different ones', async () => {
  const f = watchFixture()
  await configureFactory(f, [])
  await f.scripted(...grant, 'planned')
  const io = memoryIo(f.project, f.env)
  const look = () =>
    withLocationEnv(f.env, () =>
      openIntake({
        ...{ root: f.project, store: f.store, io, usage: '', notes: [] },
        options: { client: 'opencode' },
        authorized: () => ({ current: activePolicy(f.store, f.project) }),
      }).look(activePolicy(f.store, f.project), Date.now()),
    )
  let at = Date.now()
  // Each one a second later, because their order is what makes a row.
  const later = () => {
    at += 1000
    return new Date(at)
  }
  const fail = (slug: string, message: string, reason: 'refused' | 'client' = 'refused') =>
    appendEvent(
      f.store,
      f.parked(first, slug),
      f.project,
      {
        type: 'factory.stopped',
        stop: { reason, message, next: 'Look at it.' },
      },
      later(),
    )
  // A question belongs to its task, however many of them wait.
  for (const slug of ['asked-one', 'asked-two', 'asked-three'])
    appendEvent(
      f.store,
      f.parked(first, slug),
      f.project,
      {
        type: 'headless.stopped',
        stop: { reason: 'person', message: 'It waits for your decision.', next: 'Answer it.' },
      },
      later(),
    )
  expect((await look()).paused).toBeUndefined()
  fail('one', 'The client refused npm run lint in one.')
  fail('two', 'Its registry gave error 503 after 12 s.')
  fail('three', 'Its registry gave error 502 after 9 s.')
  expect((await look()).paused).toBeUndefined()
  fail('four', 'Its registry gave error 502 after 31 s.')
  expect((await look()).paused).toMatchObject({
    kind: 'repeated',
    message: expect.stringMatching(
      /The last 3 tasks stopped for the same cause \(four, three and two\)/,
    ),
  })
  await f.scripted('config', 'set', 'factory-pause-after', 'off')
  expect((await look()).paused).toBeUndefined()
  await f.scripted('config', 'set', 'factory-pause-after', '3')
  // What the person does about it also counts: they said that the factory goes on.
  saveIntake(f.store, f.project, { after: later().toISOString() })
  expect((await look()).paused).toBeUndefined()
})

it('takes nothing new while a check of the base cannot run, and names what is missing', async () => {
  const f = watchFixture()
  await configureFactory(f, [first])
  // Slower than the first time that the watch looks at whether the factory still runs.
  await f.scripted('config', 'add-check', 'lint', 'sleep 0.6; absent-linter .')
  f.git('add', '-A')
  f.git('commit', '--quiet', '--no-verify', '-m', 'chore: add a check')
  await f.scripted(...grant, 'built')
  // Nobody checks the base for a factory that is not running.
  saveFactory(f.store, f.project, { phase: 'running', started: new Date().toISOString() })
  const io = memoryIo(f.project, f.env)
  const { paused } = await withLocationEnv(f.env, () =>
    openIntake({
      ...{ root: f.project, store: f.store, io, usage: '', notes: [] },
      options: { client: 'opencode' },
      authorized: () => ({ current: activePolicy(f.store, f.project) }),
    }).look(activePolicy(f.store, f.project), Date.now()),
  )
  expect(paused).toMatchObject({
    kind: 'base',
    message: 'sleep 0.6; absent-linter . cannot run on main: absent-linter was not found.',
  })
})

it('waits longer after each stop in a row, and stops asking when the base is not the reason', () => {
  const now = Date.parse('2026-12-01T10:00:00.000Z')
  const events: RunEvent[] = []
  const add = (event: object) =>
    events.push({ at: '2026-12-01T10:00:00.000Z', run: 'r', ...event } as RunEvent)
  const stop = (kind: 'limit' | 'base', until?: string) =>
    untilSolved(
      {
        ...{ reason: 'client', message: 'It ended.', next: 'Look.' },
        project: { kind, ...(until ? { until } : {}) },
      },
      { slug: 'a', events, now },
    )
  const minutes = () => (Date.parse(stop('limit').resumes ?? '') - now) / 60_000
  const waits = Array.from({ length: 8 }, () => {
    const wait = minutes()
    add({ type: 'headless.stopped', stop: stop('limit') })
    return wait
  })
  expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60])
  expect(stop('limit', '2026-12-02T10:00:00.000Z').resumes).toBe('2026-12-02T10:00:00.000Z')
  add({ type: 'plan.checked' })
  expect(projectStops(events)).toEqual([])
  expect(minutes()).toBe(1)
  for (let index = 0; index < 3; index += 1) add({ type: 'headless.stopped', stop: stop('base') })
  expect(stop('base')).toEqual({ reason: 'client', message: 'It ended.', next: 'Look.' })
})
