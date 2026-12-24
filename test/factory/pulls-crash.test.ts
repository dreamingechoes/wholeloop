// A follow-up that died in the middle goes on from where it was, in the watch of the factory.
import { expect, it } from 'vitest'
import { crashDuring, hangPublishing } from '../helpers/crash.js'
import { prepared } from './pulls-fixture.js'

it.concurrent.each(['build', 'pull request'])(
  'works from the watch, and recovers a follow-up that died in its %s step',
  async (step) => {
    const f = await prepared()
    hangPublishing(f.env)
    f.host({})
    await f.pass()
    const before = f.run()
    f.host({ blankTitle: true })
    const args = ['factory', '--watch', '--client', 'opencode', '--json']
    let working = ''
    await crashDuring(step, args, f.project, f.env, async () => {
      working = await f.scripted('status')
    })
    expect(working).toContain(`${step} turn in progress`)
    if (step === 'build') expect(working).toContain('follow-up 1 of the pull request, build turn')
    expect(f.run()).toMatchObject({ followUps: 1, pr: { head: before.commit } })
    const { code, err } = await f.watch([() => undefined, f.stop])
    expect(code, err.join('\n')).toBe(0)
    const after = f.run()
    expect(after).toMatchObject({ followUps: 1, pr: { head: after.commit }, phase: 'in review' })
    expect(f.git('rev-list', '--count', `${before.commit}..${after.commit}`)).toBe('1')
    expect(f.count('pr.followUp')).toBe(1)
    expect(f.count('build.committed')).toBe(2)
    expect(f.count('pr.updated')).toBe(1)
    expect(after.prObservation).toMatchObject({ head: after.commit, ci: 'passed' })
  },
  60_000,
)
