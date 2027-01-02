// An unattended run takes the ready slices of every scope, and only the person approves the plan (#450).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { NAME, PRD } from '../helpers/scopes.js'
import { fixture } from './headless-fixture.js'

const INDEPENDENT = PRD.replace('weekly-digest (after email-signup)', 'weekly-digest')

it('takes a ready slice from each scope, in the order of the PRD', async () => {
  const f = await fixture()
  const ok = async (...args: string[]) => {
    const { code, err, result } = await f.invoke(args)
    expect(code, err).toBe(0)
    return result
  }
  await ok('plan', 'start', NAME, '--type', 'initiative', 'Readers follow the site by email')
  writeFileSync(join(f.root, '.wholeloop', 'work', NAME, 'initiative.md'), INDEPENDENT)
  await ok(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--kinds',
    'feat',
    '--points',
    'spec',
  )
  for (const args of [
    ['plan', 'approve', NAME, '--by', 'policy'],
    ['run', NAME],
  ])
    expect(await f.invoke(args)).toMatchObject({
      code: 3,
      result: { message: expect.stringMatching(/PRD/) },
    })
  await ok('plan', 'approve', NAME)
  // The plan of a scope is that of its initiative, so there is nothing to run in it.
  expect((await f.invoke(['run', 'email-signup'])).result.message).toBe(
    `email-signup is a scope of ${NAME}, and is planned there.`,
  )

  await ok('policy', 'grant', '--without-walls', '--until', 'draft', '--kinds', 'feat')
  const first = await f.invoke(['run', NAME])
  expect(first.result).toMatchObject({ slug: 'signup-form', stop: { reason: 'person' } })
  // The first scope waits for the person, and the second one goes on.
  const second = await f.invoke(['run', NAME])
  expect(second.result).toMatchObject({ slug: 'send-digest', stop: { reason: 'person' } })
  // An answer approves one spec, so it is never guessed which of the two it is for.
  const reply = ['--reply', 'I approve the spec as written.']
  expect(await f.invoke(['run', NAME, ...reply])).toMatchObject({
    code: 3,
    result: {
      message: 'signup-form and send-digest wait for an answer, and it can only be for one.',
    },
  })
  expect((await f.invoke(['run', 'send-digest', ...reply])).result).toMatchObject({
    endpoint: 'draft',
    stop: { reason: 'endpoint' },
  })
  // Only one waits now.
  expect((await f.invoke(['run', NAME, ...reply])).result).toMatchObject({
    slug: 'signup-form',
    endpoint: 'draft',
    stop: { reason: 'endpoint' },
  })
})
