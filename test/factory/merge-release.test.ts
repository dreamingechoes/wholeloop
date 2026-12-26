// What was merged is released once its deployment ended well, whoever merged it (#647).
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { merging } from './merge-fixture.js'

const release = (...args: string[]) =>
  merging([QUEUE[0]], '--until', 'released', '--points', ...args)

it.concurrent('records the release of what it merged after the pipeline of main', async () => {
  const f = await release('spec,result,ready,merge,release')
  await f.pass()
  f.host({ commits: { default: 'pending' } })
  await f.pass()
  await f.pass()
  expect(f.run().phase).toBe('in review')
  f.host({ commits: { default: 'success' } })
  await f.pass()
  expect(f.run()).toMatchObject({
    phase: 'released',
    laterDecisions: [{ point: 'merge' }, { point: 'release' }],
  })
  await f.pass()
  expect(f.types().filter((type) => type === 'policy.released')).toHaveLength(1)
  expect(await f.scripted('policy', 'report')).toContain('release decided by policy')
}, 60_000)

it.concurrent('leaves a deployment that failed after the merge of a person, and says it once', async () => {
  const f = await release('spec,result,ready,release')
  await f.pass()
  const { pr } = f.run()
  const commit = f.git('rev-parse', 'origin/main')
  const merged = {
    state: 'MERGED',
    mergedAt: new Date().toISOString(),
    mergeCommit: { oid: commit },
  }
  f.pull(pr?.number ?? 0, merged)
  f.host({ commits: { default: 'failure' } })
  await f.pass()
  await f.pass()
  expect(f.run().phase).toBe('in review')
  expect(f.sent().filter((told) => JSON.stringify(told).includes('is not released'))).toHaveLength(
    1,
  )
  f.host({ commits: { default: 'success' } })
  await f.pass()
  expect(f.run().phase).toBe('released')
}, 60_000)
