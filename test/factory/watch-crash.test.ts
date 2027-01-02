// A watch killed in the middle of a step is replaced by another that finishes the same item.
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, killWatch, QUEUE } from '../../measure/smoke/factory.js'
import { git } from '../../src/shared/git.js'
import { alive, controller, crashDuring, eventually, hangPublishing } from '../helpers/crash.js'
import { watchFixture } from './watch-fixture.js'

const [task] = QUEUE
const watch = ['factory', '--watch', '--client', 'opencode', '--json']

it.concurrent.each(['plan', 'build', 'pull request'])(
  'takes an item to its draft after the watch died in its %s turn',
  async (step) => {
    const f = watchFixture()
    hangPublishing(f.env)
    await configureFactory(f, [task])
    await f.scripted(
      'policy',
      'grant',
      '--without-walls',
      '--points',
      'spec',
      '--until',
      'draft',
      '--comment',
    )
    let working = ''
    const client = await crashDuring(step, watch, f.project, f.env, async () => {
      working = await f.scripted('status')
    })
    expect(working).toMatch(/^Working now\n.+ turn in progress \(for /)
    expect(alive(client)).toBe(true)
    const { slug, id } = f.runFor('31')
    const interrupted = { step, at: expect.any(String) }
    expect(await f.scripted('status')).toMatch(
      new RegExp(`${step} interrupted at \\S+, which wl run ${slug} or the next watch`),
    )
    const status = JSON.parse(await f.scripted('status', '--json'))
    expect(status.runs[0].headless).toMatchObject({ interrupted })
    const report = JSON.parse(await f.scripted('factory', 'report', '--json'))
    expect(report.items).toEqual([expect.objectContaining({ id: '31', interrupted })])
    expect(await f.scripted('factory', 'report')).toContain(`  Interrupted: ${step} interrupted at`)

    const next = controller(watch, f.project, f.env)
    const exited = once(next, 'exit')
    try {
      await eventually(() =>
        f
          .events(slug)
          .some((event) => event.type === 'factory.commented' && event.state === 'sent'),
      )
      next.kill('SIGINT')
      expect((await exited)[0]).toBe(0)
    } finally {
      next.kill('SIGKILL')
    }
    expect(alive(client)).toBe(false)
    const events = f.events(slug)
    expect(events.filter(({ type }) => type === 'headless.stopped')).toEqual([
      expect.objectContaining({ stop: expect.objectContaining({ reason: 'endpoint' }) }),
    ])
    const types = events.map(({ type }) => type)
    const recovery = types.indexOf('headless.interrupted')
    expect(events[recovery]).toMatchObject({
      interruption: { step },
      found: [`The ${step} turn had no recorded end.`],
      done: [
        `Stopped its ${step === 'pull request' ? 'wl pr command' : 'client'}, process ${client}.`,
        // The pull request reads the recorded spec, so no work files are lent to its checkout.
        ...(step === 'pull request' ? [] : ['Put the link to the work files back.']),
      ],
    })
    expect(types.indexOf('headless.started', recovery)).toBeGreaterThan(recovery)
    for (const single of ['plan.approved', 'build.committed', 'pr.opened'])
      expect(types.filter((type) => type === single)).toHaveLength(1)
    const run = f.runFor('31')
    expect(run.id).toBe(id)
    expect(run.headless?.turns.map((turn) => [turn.step, turn.interrupted ?? false])).toEqual(
      ['plan', 'build', 'pull request'].flatMap((name) =>
        name === step
          ? [
              [name, true],
              [name, false],
            ]
          : [[name, false]],
      ),
    )
    expect(git(f.project, ['rev-list', '--count', `main..${run.branch}`])).toBe('1')
    expect(f.pullRequests()).toHaveLength(1)
    const comments = readFileSync(`${f.env.WL_SMOKE_TASKS}.comments`, 'utf8')
    expect(comments.match(new RegExp(`${slug}: draft`, 'g'))).toHaveLength(1)
  },
)

it.concurrent('has the smoke kill its watch while the client builds', async () => {
  const f = watchFixture()
  await configureFactory(f, [task])
  await f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  f.env.WHOLELOOP_TEST_RUN_HANG = 'build'
  const [line] = await killWatch(f, ['--client', 'opencode'], 5)
  delete f.env.WHOLELOOP_TEST_RUN_HANG
  const { slug } = f.runFor('31')
  expect(line).toMatch(new RegExp(`^Killed the watch .+ during the build turn of ${slug}\\.$`))
  const next = await f.watch([f.stop])
  expect(next.report.items).toEqual([expect.objectContaining({ slug, endpoint: 'built' })])
})
