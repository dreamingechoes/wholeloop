// A merge is said once on its pull request, and nothing else follows until main passes (#646).
import { expect, it } from 'vitest'
import { merging } from './merge-fixture.js'

it.concurrent('merges once, says so on the pull request, and waits for the pipeline of main', async () => {
  const f = await merging()
  f.host({ commits: { default: 'pending' } })
  await f.pass()
  await f.pass()
  const merge = f.run().policyMerge
  expect(merge).toMatchObject({ method: 'merge', branch: 'main', number: f.run().pr?.number })
  expect(f.onMain('titles.js')).toContain('replace')
  expect(f.comments()).toContain('Merged into main by the policy policy-')
  expect(f.comments()).toContain('Review by angles 10, 10')
  expect(f.comments()).toContain('No person read this change before its merge.')
  await f.pass(10)
  expect(f.run().policyMerge?.pipeline).toBeUndefined()
  expect(f.sent()).toHaveLength(0)
  await f.pass(60)
  expect(f.sent().at(-1)?.WHOLELOOP_NOTIFY_TEXT).toContain('has not ended 60 minutes after')
  f.host({ commits: { default: 'success' } })
  await f.pass()
  expect(f.run().policyMerge).toMatchObject({ commit: merge?.commit, pipeline: 'passed' })
  expect(f.asked()).toHaveLength(1)
  for (const words of [await f.scripted('status'), await f.scripted('factory', 'report')])
    expect(words).toContain(
      `merged into main by the policy as ${merge?.commit?.slice(0, 7)}, and its pipeline passed`,
    )
  expect(await f.scripted('view', '--json')).toContain(
    'Merged by the policy, and no person read it',
  )
  expect(await f.scripted('policy', 'report')).toMatch(
    /merge decided by policy .*No person read the change\..*test-1/,
  )
}, 60_000)
