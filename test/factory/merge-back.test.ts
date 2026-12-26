// Taking a merge back can be impossible, or be granted too (#646).
import { expect, it } from 'vitest'
import { broken } from './merge-fixture.js'

it.concurrent('says so when later commits do not let the change be taken back', async () => {
  const f = await broken('success')
  f.host({ commits: { default: 'failure', [f.run().policyMerge?.base ?? '']: 'success' } })
  f.others('titles.js', `${f.onMain('titles.js').replace('replace', 'replaceAll')}\n`)
  const report = await f.pass()
  const { policyMerge: merge } = f.run()
  expect(merge).toMatchObject({ broke: true, notReverted: expect.stringContaining('same lines') })
  expect(report.factory.message).toContain('The change could not be taken back')
  await f.pass()
  expect(f.types().filter((type) => type === 'policy.not-reverted')).toHaveLength(1)
}, 60_000)

it.concurrent('merges the way back when the person granted that too', async () => {
  const f = await broken('success', '--revert')
  f.host({ checks: ['pending'] })
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
  f.host({ checks: ['pass'] })
  await f.pass()
  expect(f.asked()).toHaveLength(2)
  const { policyMerge: merge } = f.run()
  expect(merge?.revert?.commit).toBeTruthy()
  expect(f.onMain('titles.js')).toBe(f.git('show', `${merge?.base}:titles.js`))
  await f.pass()
  expect(f.run().policyMerge?.over).toBe('pipeline')
}, 60_000)
