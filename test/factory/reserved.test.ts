// The factory leaves a task that a reserved check sent back too often, says it once and goes on (#683).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { isolatePath } from './fixture.js'
import { watchFixture } from './watch-fixture.js'

const [first, second] = QUEUE

it('parks the task once with its three ways on, and takes the others', async () => {
  const f = watchFixture()
  isolatePath(f)
  await configureFactory(f, [first, second])
  await f.notifier()
  await f.scripted('config', 'set', 'reserved-rounds', '1', '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'draft',
      '--points',
      'result',
      '--runs',
      '4',
    ],
    ...['--hours', '1,2', '--paths', 'titles.js,titles.test.js'],
  )
  f.env.WHOLELOOP_TEST_RUN_GIVES_UP = '1'
  const [parked, other] = [String(first.number), String(second.number)]
  let sent = 0
  const { code, text } = await f.watch(
    [
      async () => {
        // The person reserves a check with the plan, before approving it.
        const { id, slug } = f.runFor(parked)
        await f.scripted('plan', 'reserve', slug)
        const folder = reservedFolder(f.store, id)
        writeFileSync(
          join(folder, 'reserved.md'),
          '- [ ] Titles keep their case — checked by command "exit 1"\n',
        )
        await f.scripted('answer', slug, 'I approve the spec as written.')
        sent = f.sent().length
      },
      async () => {
        expect(f.runFor(parked).headless?.stop).toMatchObject({
          ...{ reason: 'person', step: 'build', held: true },
          next: expect.stringContaining('--accept'),
        })
        expect(f.sent()).toHaveLength(sent + 1)
        delete f.env.WHOLELOOP_TEST_RUN_GIVES_UP
        await f.scripted('answer', f.runFor(other).slug, 'I approve the spec as written.')
      },
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(code, text).toBe(0)
  expect(f.sent()).toHaveLength(sent + 1)
  expect(f.runFor(parked)).toMatchObject({ commit: null, pr: null })
  expect(f.runFor(other).pr).toBeTruthy()
})
