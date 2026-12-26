// How often a reserved check may send a build back, and what the person can do then (#683).
import { describe, expect, it } from 'vitest'
import { SLUG } from '../helpers/flow.js'
import { MARK, RULES, reservedPlan, rule, SOLUTIONS, spent, THREE } from './reserved-fixture.js'

const COMMIT = ['build', 'commit', SLUG, '--message', 'fix: collapse spaces in titles']
const RESERVE = ['plan', 'reserve', SLUG]

describe('a rule that sent the change back too often', () => {
  it('stops the build, and its count is only for the person', async () => {
    const f = await spent()
    expect(f.state()?.reserved?.told).toEqual([{ rule: THREE, times: 2, since: 2 }])
    expect((await f.wl(RESERVE)).out).toContain(`${THREE}   sent the change back 2 times`)
    f.solve(SOLUTIONS.right)
    const again = await f.check()
    expect(again.code).toBe(3)
    expect(again.err).toContain('came back 2 times for the same reserved check')
    for (const way of ['correct the rule', '--more', '--accept']) expect(again.err).toContain(way)
    expect(f.state()?.attempts).toBe(2)
  })

  it('stops after the number of the settings', async () => {
    const f = await reservedPlan()
    await f.wl(['config', 'set', 'reserved-rounds', '1', '--user'])
    await f.reserve()
    await f.approve()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.pairs)
    expect((await f.check()).out).toContain('the person decides now')
    expect((await f.check()).err).toContain('came back once')
    expect((await f.wl(['config', 'set', 'reserved-rounds', '0', '--user'])).code).toBe(3)
  })

  it('lets the builder go on when the person says so', async () => {
    const f = await spent()
    expect((await f.wl([...RESERVE, '--more'])).code).toBe(0)
    f.solve(SOLUTIONS.right)
    expect((await f.check()).code).toBe(0)
    // Nothing holds it back now, and the count of what it told stays.
    expect((await f.wl([...RESERVE, '--more'])).code).toBe(3)
    expect(f.state()?.reserved?.told).toEqual([{ rule: THREE, times: 2, since: 0 }])
  })

  it('gives back the attempts of a rule that was wrong', async () => {
    const f = await spent()
    expect(f.state()?.attempts).toBe(2)
    // Another rule changes nothing of them.
    f.put(`${MARK}-every.js`, rule('a  b', 'a b'))
    await f.approve()
    expect(f.state()?.attempts).toBe(2)
    f.put(`${MARK}-three.js`, rule('a  b', 'a b'))
    await f.approve()
    expect(f.state()).toMatchObject({ attempts: 0, lastCheck: null })
    expect(f.state()?.reserved?.told).toBeUndefined()
    expect((await f.check()).code).toBe(0)
    expect(f.state()?.attempts).toBe(1)
  })

  it.each(['correct', 'accept'])('opens a build without attempts left again: %s', async (way) => {
    const f = await spent('2')
    expect(f.state()?.phase).toBe('blocked')
    const more = await f.wl([...RESERVE, '--more'])
    expect(more.out).toContain(
      `no attempts left. Give it more with wl build start ${SLUG} --limit 4`,
    )
    if (way === 'accept') {
      expect((await f.wl([...RESERVE, '--accept', 'Enough.'])).code).toBe(0)
    } else {
      f.put(`${MARK}-three.js`, rule('a  b', 'a b'))
      await f.approve()
      expect(f.state()).toMatchObject({ phase: 'building', attempts: 0 })
      expect((await f.check()).code).toBe(0)
    }
    expect((await f.wl(COMMIT, { own: false, cwd: f.worktree })).code).toBe(0)
  })

  it('keeps the attempts that another rule used too', async () => {
    const f = await reservedPlan()
    await f.reserve()
    await f.approve()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.first)
    await f.check()
    f.put('reserved.md', `${RULES.split('\n')[0]}\n`)
    await f.approve()
    expect(f.state()?.attempts).toBe(1)
  })
})
