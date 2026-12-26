// What was asked of the code host is asked once, also when its answer is lost (#646).
import { expect, it } from 'vitest'
import { appendEvent } from '../../src/state/store.js'
import { merging } from './merge-fixture.js'

it.concurrent('does not merge twice when its answer was lost, or when it stopped before asking', async () => {
  const f = await merging()
  f.host({ merging: { lost: true } })
  await f.pass()
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
  expect(f.run().policyMerge?.commit).toBeTruthy()
  expect(f.types().filter((type) => type === 'policy.merged')).toHaveLength(1)

  const g = await merging()
  g.host({ merging: { status: 'UNKNOWN' } })
  await g.pass()
  const { id, pr, commit = '' } = g.run()
  const place = { url: pr?.url ?? '', number: pr?.number ?? 0, branch: 'main', head: commit ?? '' }
  // The power went out between the record and the host.
  appendEvent(g.store, id, g.project, {
    ...{
      type: 'policy.merging',
      ...place,
      base: g.git('rev-parse', 'origin/main'),
      method: 'merge',
    },
    policy: { id: 'policy-000000', point: 'merge', heard: 'policy', evidence: 'None.' },
  })
  g.host({ merging: {} })
  await g.pass()
  expect(g.types()).toContain('policy.not-merged')
  expect(g.asked()).toHaveLength(1)
  expect(g.run().policyMerge?.commit).toBeTruthy()
}, 60_000)
