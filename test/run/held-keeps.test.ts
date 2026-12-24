// What a build with a minimum keeps: the minimum it began with, the round where it was killed, and the
// approval of the person after its review.
import { expect, it } from 'vitest'
import { alive, crashDuring } from '../helpers/crash.js'
import { asked, told } from '../review/angles-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { commits, finds, held, minimum, rounds, spent } from './held-fixture.js'
import { APPROVE, grant } from './recovery-fixture.js'
import { stateOf } from './review-fixture.js'

it('keeps the minimum that it started with', async () => {
  const { f, slug } = await spent()
  await f.invoke(['config', 'set', 'review-minimum', '1', '--user'])
  await f.invoke(['config', 'set', 'review-angles', 'security', '--user'])
  const { result } = await f.invoke(['build', 'finish', slug])
  expect(result).toMatchObject({ next: null, review: { standing: 'stopped', minimum: 10 } })
  expect(stateOf(f, slug).gate?.angles.map(({ angle }) => angle)).toEqual(['correctness', 'tests'])
})

it('goes on from the round where its controller was killed', async () => {
  const { f, slug } = await held()
  const plan = told({ tests: { hangs: 1 } })
  const client = await crashDuring('none', ['run', slug], f.root, f.environment(plan))
  expect(commits(f)).toBe(0)
  const { code, result } = await f.invoke(['run', slug], plan)
  expect(code, JSON.stringify(result.stop)).toBe(0)
  expect(alive(client)).toBe(false)
  expect(asked(f).sort()).toEqual(['correctness', 'tests', 'tests'])
  expect(rounds(f)).toHaveLength(1)
  expect(commits(f)).toBe(1)
}, 20_000)

it('shows the person only a result that passed, when they approve it', async () => {
  const f = await fixture('spec-and-result')
  await grant(f, 'draft', '--points', 'spec', '--attempts', '3', '--hours', '1')
  const { slug } = (await f.invoke(idea)).result
  await minimum(f)
  const { result } = await f.invoke(['run', slug, '--reply', APPROVE], finds(true))
  expect(result.stop, JSON.stringify(result.stop)).toMatchObject({
    reason: 'person',
    step: 'build',
  })
  expect(result.stop.message).toContain('needs a person’s review or approval')
  expect(rounds(f).at(-1)).toMatchObject({ round: 2, passed: true })
  expect(commits(f)).toBe(0)
  const on = await f.invoke(['run', slug, '--reply', 'I approve the checked result.'])
  expect(on.result.endpoint, JSON.stringify(on.result.stop)).toBe('draft')
  expect(rounds(f)).toHaveLength(2)
})
