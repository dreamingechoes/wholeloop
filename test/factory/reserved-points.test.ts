// A factory with nobody there takes a task to an integration branch with checks that its builder never
// saw, and leaves for the person, once, the one that gets none (#684).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { told } from '../review/angles-fixture.js'
import { answers, asked, every } from '../run/reserve-fixture.js'
import { granted } from './held-ready-fixture.js'

const [ITEM] = QUEUE
/** The watch of these tests names a client, and then the model of the settings does not count. */
const LOCAL = ['--model', 'fixture/local']
const EVIDENCE = '1 reserved check passed. A model wrote them, and no person read them.'

async function queue(given: Parameters<typeof answers>[0]) {
  const f = await granted(
    [ITEM],
    ...['--until', 'integrated', '--integration', 'review/queue'],
    ...['--points', 'spec,result,ready,integrate'],
  )
  await f.scripted('config', 'set', 'build-model', 'fixture/local', '--user')
  await f.scripted('config', 'set', 'reserve-model', 'fixture/other', '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--review',
      'angles',
      '--runs',
      '4',
      '--hours',
      '1,2',
    ],
    ...['--paths', 'titles.js,titles.test.js', '--until', 'integrated'],
    ...['--integration', 'review/queue', '--points', 'spec,result,ready,integrate', '--reserved'],
  )
  Object.assign(f.env, told({}), answers(given))
  f.host('pass')
  const pass = (...more: string[]) =>
    f.watch([() => {}, f.stop], { args: ['--interval', '5', ...more] })
  return { ...f, pass, run: () => f.runFor(String(ITEM.number)) }
}

it('says it at each point after the draft', async () => {
  const f = await queue({ writer: [every], reader: [asked(1)] })
  const { text } = await f.pass(...LOCAL)
  expect(f.run().integrated?.branch, text).toBe('review/queue')
  const decisions = new Map(f.run().policyDecisions?.map((one) => [one.point, one.evidence]))
  for (const point of ['ready', 'integrate'] as const)
    expect(decisions.get(point), point).toContain(EVIDENCE)
  const body = f.pullRequests().find(({ head }) => head !== 'review/queue')?.body
  expect(body).toContain('### Checks that the builder did not see')
  expect(body).toContain('A model wrote them, and no person read them.')
})

it('tells the person once when a task gets none', async () => {
  const f = await queue({ writer: ['No checks.'] })
  await f.pass(...LOCAL)
  expect(f.run()).toMatchObject({
    ...{ history: [], commit: null },
    headless: { stop: { reason: 'person', step: 'build' } },
  })
  expect(f.sent()).toHaveLength(1)
  await f.pass(...LOCAL)
  expect(f.sent()).toHaveLength(1)
})

it('takes nothing when the command names the model that writes them', async () => {
  const f = await queue({ writer: [every], reader: [asked(1)] })
  const { code, text } = await f.pass('--model', 'fixture/other')
  expect(code).not.toBe(0)
  expect(text).toContain('would do both')
})
