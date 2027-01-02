// The policy merges a change that nobody read, and only when everything that it asks for is there (#646).
import { expect, it } from 'vitest'
import { READY } from './held-ready-fixture.js'
import { MERGE, merging } from './merge-fixture.js'

const REVIEW = ['--review', 'angles', '--runs', '4', '--hours', '1,2']
const PATHS = ['--paths', 'titles.js,titles.test.js']

it.concurrent('leaves each change that misses a condition, says why, and merges it once nothing is missing', async () => {
  const f = await merging()
  // A rule of the host stands in the way from the first moment.
  f.host({ reviewDecision: 'REVIEW_REQUIRED', merging: { status: 'BLOCKED' } })
  await f.pass()
  await f.pass()
  expect(f.run().ready).toBeTruthy()
  expect(f.stopped()).toContain('it needs an approving review')
  f.host({ reviewDecision: null })
  const missing: [string, Parameters<typeof f.host>[0], string | null][] = [
    [
      'a named rule',
      { merging: { status: 'BLOCKED', rules: [{ type: 'required_signatures' }] } },
      'main asks for signed commits',
    ],
    ['a rule without a name', { merging: { status: 'BLOCKED' } }, 'does not say which one'],
    ['a conflict', { merging: { status: 'DIRTY' } }, 'It conflicts with main'],
    [
      'a commit after the review',
      { merging: { head: 'f'.repeat(40) } },
      'A commit arrived after its review: fffffff',
    ],
    ['another base', { merging: { base: 'next' } }, 'It goes into next'],
    ['no check at all', { merging: {}, checks: [] }, 'a policy never merges without one'],
    ['only skipped checks', { checks: ['skipping'] }, 'a policy never merges without one'],
    ['a check that runs', { checks: ['pass', 'pending'] }, null],
    [
      'a required check that did not start',
      { checks: ['pass'], merging: { status: 'BLOCKED', required: ['signed off'] } },
      null,
    ],
    ['a host that has not decided', { merging: { status: 'UNKNOWN' } }, null],
  ]
  for (const [name, answer, why] of missing) {
    const before = f.stopped()
    f.host(answer)
    const report = await f.pass()
    if (why) expect(f.stopped(), name).toContain(why)
    else expect(f.stopped(), name).toBe(before)
    if (name.includes('did not start'))
      expect(report.factory.notes.join(' ')).toContain('did not start signed off yet')
    expect(f.asked(), name).toEqual([])
  }
  f.host({ merging: {} })
  // A policy with another review does not know this one.
  await f.scripted('config', 'set', 'review-angles', 'correctness,tests,security', '--user')
  await f.scripted('policy', 'grant', '--without-walls', ...REVIEW, ...PATHS, ...MERGE)
  await f.pass()
  expect(f.stopped()).toContain('is not merged by the policy')
  await f.scripted('config', 'set', 'review-angles', 'correctness,tests', '--user')
  // Without the point by name, the same change stays ready for the person.
  await f.scripted('policy', 'grant', '--without-walls', ...REVIEW, ...PATHS, ...READY)
  await f.pass()
  await f.scripted('policy', 'grant', '--without-walls', ...REVIEW, ...PATHS, ...MERGE)
  await f.scripted('config', 'set', 'policy-person', 'merge')
  expect((await f.pass()).factory.notes.join(' ')).toContain('leave each merge with a person')
  expect(f.asked()).toEqual([])
  await f.scripted('config', 'set', 'policy-person', 'none')
  await f.pass()
  expect(f.asked()).toHaveLength(1)
  expect(f.asked()[0]).toBe(`${f.run().pr?.number} merge ${f.run().commit}`)
})
