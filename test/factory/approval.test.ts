import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { fixture } from './fixture.js'

const [firstTask] = QUEUE

it.concurrent('answers the repository approval stop from the terminal', async () => {
  const f = fixture()
  await configureFactory(f, [firstTask], 'spec')
  const grant = await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'planned',
    '--points',
    'spec,ready',
    '--attempts',
    '2',
  )
  expect(grant).toContain(
    'spec: not delegated, .wholeloop/config.json sets approvals to spec. To delegate it, run wl config set approvals none, or remove the point.',
  )
  expect(grant).toContain('Practical endpoint: planned after your spec approval.')
  f.env.WHOLELOOP_TEST_RUN_MODE = 'force-policy'
  const intake = JSON.parse((await f.command(['factory', '--client', 'opencode', '--json'])).output)
  const name = intake.items[0].slug
  expect(intake.items[0].stop).toMatchObject({
    reason: 'person',
    next: `wl run ${name} --reply "<answer>"`,
  })
  delete f.env.WHOLELOOP_TEST_RUN_MODE
  const approved = await f.command([
    'run',
    name,
    '--reply',
    'I approve the spec as written.',
    '--json',
  ])
  const draft = JSON.parse(approved.output)
  expect(draft, approved.output).toMatchObject({
    endpoint: 'planned',
    stop: { reason: 'endpoint' },
  })
})
