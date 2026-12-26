// A watch merges, follows the pipeline of main and stops for one that breaks, pass after pass (#646).
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { merging } from './merge-fixture.js'

it.concurrent('merges in one pass, and takes nothing new once main is broken', async () => {
  const f = await merging()
  const result = await f.watch(
    [
      () => expect(f.asked()).toEqual([]),
      () => {
        const { commit } = f.run().policyMerge ?? {}
        expect(commit).toBeTruthy()
        f.host({ commits: { default: 'success', [commit ?? '']: 'failure' } })
        writeFileSync(f.env.WL_SMOKE_TASKS ?? '', JSON.stringify([QUEUE[0], QUEUE[1]]))
      },
      () => {
        expect(f.sent().at(-1)?.WHOLELOOP_NOTIFY_TEXT).toContain('The pipeline of main failed')
        expect(listRuns(f.store, { repo: f.project })).toHaveLength(1)
        expect(f.run().policyMerge?.revert?.url).toBeTruthy()
        f.host({ commits: { default: 'success' } })
      },
      () => expect(f.run().policyMerge?.over).toBe('pipeline'),
      () => {
        expect(f.run('32').phase).toBe('in review')
        return f.stop()
      },
      f.stop,
    ],
    { args: ['--interval', '5'] },
  )
  expect(result.code, result.text).toBe(0)
  expect(f.sent()).toHaveLength(1)
}, 60_000)

it.concurrent('corrects a check that fails before it merges', async () => {
  const f = await merging()
  await f.pass()
  f.host({ checks: ['fail'] })
  await f.pass()
  expect(f.asked()).toEqual([])
  expect(f.run().followUp).toBe(1)
}, 60_000)
