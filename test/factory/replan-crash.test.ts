// A plan that corrects its spec goes on after its controller died (#569).
import { expect, it } from 'vitest'
import { crashDuring } from '../helpers/crash.js'
import { finished, id, NO, prepared, SPEC, YES } from './replan-fixture.js'

it('goes on with the plan after its controller was killed there', async () => {
  const f = await prepared([SPEC, { code: '// a tab too' }], [YES, NO])
  await crashDuring('replan', ['factory', '--watch', '--client', 'opencode'], f.project, f.env)
  expect(f.runFor(id).replanned).toBeTruthy()
  const { run, types, stop } = await finished(f)
  expect(run.pr, JSON.stringify(stop)).toBeTruthy()
  expect(types('build.started', 'build.replanned', 'plan.approved', 'build.committed')).toEqual([
    ...['plan.approved', 'build.started', 'build.replanned', 'plan.approved', 'build.committed'],
  ])
}, 30_000)
