// Rehearse the same defaults as the task, while the trial owns every executable.
import { expect, it } from 'vitest'
import { writeTarget } from '../../src/check/config.js'
import { carriedSettings } from '../../src/rehearse/settings.js'
import { person } from './fixture.js'
import { everything, NO_LATER, play } from './play.js'

it('keeps the team and personal choices separate and uses the trial readers', async () => {
  const f = await person()
  const shared = { flow: 'light', qa: 'off', 'qa-rounds': 2 }
  writeTarget(f.repo, 'shared', { ...shared, 'qa-model': 'private', 'qa-client': 'unused' })
  await f.set('set', 'flow', 'full')
  await f.set('set', 'qa-readers', '2')
  await f.set('set', 'qa-model', 'private')
  const carried = carriedSettings(f.repo, f.store, f.env)
  expect(carried.shared).toEqual(shared)
  expect(carried.person).toMatchObject({ flow: 'full', 'qa-readers': 2 })
  expect(carried.person).not.toHaveProperty('qa-model')
  expect(carried.person).not.toHaveProperty('qa-client')
})

it.each(['on', 'each'])('finishes the invented change with QA %s', async (qa) => {
  const f = await person()
  await f.set('set', 'flow', 'full')
  if (qa === 'each') await f.set('set', 'qa', qa)
  await f.set('set', 'qa-model', 'private')
  const carried = carriedSettings(f.repo, f.store, f.env)
  expect(carried.person.flow).toBe('full')
  const grant = everything({ ...NO_LATER, until: 'draft', points: ['spec', 'result'] })
  expect(await play('whole', grant, carried)).toMatchObject({ passed: true, happened: 'one draft' })
})
