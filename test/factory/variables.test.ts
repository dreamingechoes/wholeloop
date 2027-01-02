// A base that only misses a variable stops the factory, which says the name and the setting (#608).
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { listRuns } from '../../src/state/runs.js'
import { watchFixture } from './watch-fixture.js'

it('takes nothing while the checks miss a variable, and goes on once it is granted', async () => {
  const f = watchFixture()
  appendFileSync(
    join(f.project, 'titles.test.js'),
    "if (!process.env.DATABASE_URL) throw new Error('It needs a database.')\n",
  )
  await configureFactory(f, [QUEUE[0]])
  Object.assign(f.env, { DATABASE_URL: 'value-of-the-database', REGISTRY_TOKEN: 'value' })
  const grant = () =>
    f.scripted('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'built')
  const pass = () => f.command(['factory', '--client', 'opencode'])
  await grant()
  const { output } = await pass()
  expect(output).toContain(
    'node titles.test.js passes on main with every variable, and fails with the ones of the policy. The project names DATABASE_URL, which stays out.',
  )
  expect(output).toContain(
    'Add the ones that it needs with wl config set turn-env <name>, and grant the policy again.',
  )
  expect(output).not.toContain('value')
  expect(listRuns(f.store)).toEqual([])

  await f.scripted('config', 'set', 'turn-env', 'DATABASE_URL')
  f.saveSetup()
  await grant()
  await pass()
  expect(listRuns(f.store)).toMatchObject([{ phase: 'committed' }])
})
