// A held build whose result needs an approval: the policy gives it where it covers the point, and the
// person does everywhere else.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { fixture, idea } from './headless-fixture.js'
import { finds, minimum, rounds } from './held-fixture.js'
import { APPROVE, grant } from './recovery-fixture.js'
import { stateOf } from './review-fixture.js'

it('approves its own result when the person granted a review by angles', async () => {
  const f = await fixture()
  // Nobody wrote how often this repository stops, so the default asks for the result.
  const path = join(f.root, '.wholeloop', 'config.json')
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify(config))
  git(f.root, ['commit', '-qam', 'chore: leave the approvals open'])
  git(f.root, ['push', '-q', 'origin', 'HEAD'])
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await minimum(f)
  const points = ['--points', 'spec,result', '--attempts', '3', '--hours', '1']
  await grant(f, 'draft', ...points, '--review', 'angles')
  // It leaves the option out, and nobody else could take the decision.
  const env = { ...finds(true), WHOLELOOP_TEST_RUN_FORGETS_BY: '1' }
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(result.decisions).toMatchObject([{ point: 'result', angles: [10, 10] }])
  expect(rounds(f).map(({ passed }) => passed)).toEqual([false, true])
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toMatch(
    /result decided by policy \S+\. Review by angles 10, 10, minimum 10\. No person/,
  )
})

it('waits for the person when the policy does not cover the result', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await minimum(f)
  // The policy does not cover the result, so an answer of the person is still needed.
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')
  const { result } = await f.invoke(['run', slug], finds(true))
  const reason = 'The result needs a person’s review or approval.'
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'person', message: reason })
  expect(stateOf(f, slug).commit).toBeFalsy()
  const log = await f.text(['log', slug])
  expect(log).toContain(`Waited for the person: ${reason}`)
  expect(log).not.toContain('Asked the person')
  // Its answer is the approval of these files, as before.
  const answered = await f.invoke(
    ['run', slug, '--reply', 'I approve the checked result.'],
    finds(true),
  )
  expect(answered.result.endpoint, JSON.stringify(answered.result.stop)).toBe('draft')
  expect(answered.result.decisions).toEqual([])
})
