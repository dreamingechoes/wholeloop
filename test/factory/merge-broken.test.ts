// A merge that breaks the main branch stops the factory, and the way back is ready before the person (#646).
import { expect, it } from 'vitest'
import { broken } from './merge-fixture.js'

it.concurrent('prepares a draft that takes the change back, and starts nothing until main works', async () => {
  const f = await broken('success')
  const report = await f.pass()
  const { policyMerge: merge } = f.run()
  expect(merge).toMatchObject({ pipeline: 'failed', broke: true, checks: ['main tests'] })
  const number = merge?.revert?.number ?? 0
  const draft = f.pull(number)
  expect(draft).toMatchObject({ state: 'OPEN', isDraft: true, baseRefName: 'main' })
  expect(draft.title).toMatch(/^revert: /)
  expect(draft.body).toContain('main tests')
  expect(f.git('rev-parse', `${draft.headRefOid}^{tree}`)).toBe(
    f.git('rev-parse', `${merge?.base}^{tree}`),
  )
  expect(report.factory.message).toContain('The pipeline of main failed after the policy merged')
  expect(report.factory.message).toContain(draft.url)
  expect(f.sent()).toHaveLength(1)
  await f.pass()
  expect(f.pull(number).isDraft).toBe(true)
  expect(f.types().filter((type) => type === 'policy.reverting')).toHaveLength(1)
  expect(await f.scripted('status')).toContain(`${draft.url} takes it back`)
  // Somebody corrected main in another way.
  f.host({ commits: { default: 'success' } })
  const after = await f.pass()
  expect(f.run().policyMerge?.over).toBe('pipeline')
  expect(after.factory.message).not.toContain('failed after')
}, 60_000)

it.concurrent('takes nothing back when main was broken before, and goes on at the word of the person', async () => {
  const f = await broken('failure')
  const report = await f.pass()
  expect(report.factory.message).toContain('so nothing was taken back')
  expect(f.run().policyMerge?.revert).toBeUndefined()
  await f.command(['factory', 'start'])
  await f.pass()
  expect(f.run().policyMerge?.over).toBe('person')
}, 60_000)
