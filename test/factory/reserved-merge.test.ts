// The last point where nobody reads a change asks for the checks that its builder never saw too (#684).
import { expect, it } from 'vitest'
import { answers, asked, every } from '../run/reserve-fixture.js'
import { READY } from './held-ready-fixture.js'
import { MERGE, merging } from './merge-fixture.js'

const EVIDENCE = '1 reserved check passed. A model wrote them, and no person read them.'

async function queue(given: Parameters<typeof answers>[0]) {
  const f = await merging()
  await f.scripted('config', 'set', 'build-model', 'fixture/local', '--user')
  const grant = (...policy: string[]) =>
    f.scripted(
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
      ...['--paths', 'titles.js,titles.test.js', ...policy],
    )
  Object.assign(f.env, answers(given))
  const pass = () => f.pass(5, '--model', 'fixture/local')
  const reserves = () => f.scripted('config', 'set', 'reserve-model', 'fixture/other', '--user')
  return { ...f, grant, pass, reserves }
}

it('merges a change with them, and the decision says who wrote them', async () => {
  const f = await queue({ writer: [every], reader: [asked(1)] })
  await f.reserves()
  await f.grant(...MERGE, '--reserved')
  await f.pass()
  await f.pass()
  expect(f.asked(), f.stopped()).toHaveLength(1)
  const merge = f.events(f.run().slug).find(({ type }) => type === 'policy.merging')
  expect(JSON.stringify(merge)).toContain(EVIDENCE)
})

it('leaves one that was ready without them, and tells the person once', async () => {
  const f = await queue({ writer: [every], reader: [asked(1)] })
  await f.grant(...READY)
  await f.pass()
  await f.pass()
  expect(f.run()).toMatchObject({ ready: expect.anything() })
  await f.reserves()
  await f.grant(...MERGE, '--reserved')
  const before = f.sent().length
  await f.pass()
  await f.pass()
  expect(f.stopped()).toContain('needs reserved checks that passed')
  expect(f.asked()).toEqual([])
  expect(f.sent()).toHaveLength(before + 1)
  // The same change goes on when the grant does not ask for them.
  await f.grant(...MERGE)
  await f.pass()
  expect(f.asked(), f.stopped()).toHaveLength(1)
})
