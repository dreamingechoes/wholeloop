// What a reserved check tells whoever builds, how often, and what the person can do then (#683).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readRun } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { EVERY, MARK, RULES, reservedPlan, rule, SOLUTIONS, THREE } from './reserved-fixture.js'

const COMMIT = ['build', 'commit', SLUG, '--message', 'fix: collapse spaces in titles']
const RESERVE = ['plan', 'reserve', SLUG]
const SESSIONS = {
  claude: { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'one' },
  codex: { CODEX_THREAD_ID: 'one' },
  opencode: { OPENCODE_SESSION_ID: 'one' },
}

/** A build that one rule sent back as many times as it may. */
async function spent(limit = '4') {
  const f = await reservedPlan()
  await f.reserve()
  await f.approve()
  await f.wl(['build', 'start', SLUG, '--limit', limit], { own: false })
  f.solve(SOLUTIONS.pairs)
  expect((await f.check()).out).toContain('Nobody can show you the command or its data.')
  f.solve(`${SOLUTIONS.pairs}// again\n`)
  const last = await f.check()
  expect(last.out).toContain('the person decides now')
  return f
}

describe('what the builder receives', () => {
  it.each(Object.entries(SESSIONS))('is the rule and nothing else in %s', async (_, env) => {
    const f = await reservedPlan()
    await f.reserve()
    await f.approve()
    const turn = (args: string[], cwd = f.worktree) => f.wl(args, { own: false, cwd, env })
    await turn(['build', 'start', SLUG], f.repo)
    f.solve(SOLUTIONS.first)
    const first = await turn(['check', '--for', SLUG])
    expect(first.out).toContain(`  ✗ ${EVERY}\n  ✗ ${THREE}`)
    expect(first.out).toContain('First add a visible test that fails for the same reason')
    expect(first.out).not.toContain('No visible test changed')
    f.solve(SOLUTIONS.pairs)
    const second = await turn(['check', '--for', SLUG])
    expect(second.out).toContain('No visible test changed since it failed before.')
    const told = [first, second, await turn(['build', 'finish', SLUG, '--json'])]
    for (const { out, err } of told) expect(`${out}${err}`).not.toContain(MARK)
  })

  it('says whether a visible test came first', async () => {
    const f = await reservedPlan()
    await f.reserve()
    await f.approve()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.pairs)
    await f.check()
    const file = join(f.worktree, 'titles.test.js')
    writeFileSync(file, `${readFileSync(file, 'utf8')}// three spaces\n`)
    const { out } = await f.check()
    expect(out).not.toContain('No visible test changed')
    expect(f.state()?.lastCheck?.reserved).toMatchObject({ failed: [THREE], tested: true })
  })
})

it('warns about a rule that says a value of its own files', async () => {
  const f = await reservedPlan()
  await f.reserve(
    `${RULES}- [ ] The title of order-4417 stays — checked by command "node reserved/order.js"\n- [ ] A title that says "blue whale" stays — checked by command "node reserved/whale.js"\n`,
  )
  f.put('order.js', '// order-4417\n')
  f.put('whale.js', '// blue whale\n')
  const { out } = await f.wl([...RESERVE, '--check'])
  expect(out).toContain('says order-4417, which its check uses')
  expect(out).toContain('says blue whale, which its check uses')
  expect(out.match(/which its check uses/g)).toHaveLength(2)
})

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

describe('a change with a rule that failed', () => {
  it('is accepted only by the person, for the files that they saw', async () => {
    const f = await spent()
    const accept = [...RESERVE, '--accept', 'Two spaces are enough for us.']
    for (const env of Object.values(SESSIONS)) {
      expect((await f.wl(accept, { own: false, env })).code).toBe(3)
      expect((await f.wl([...RESERVE, '--more'], { own: false, env })).code).toBe(3)
    }
    expect((await f.wl([...RESERVE, '--accept', ' '])).code).toBe(2)
    expect((await f.wl([...accept, '--more'])).code).toBe(2)
    f.solve(`${SOLUTIONS.pairs}// other files\n`)
    expect((await f.wl(accept)).err).toContain('changed after the check that you would accept')
    f.solve(`${SOLUTIONS.pairs}// again\n`)
    expect((await f.wl(accept)).out).toContain(`You took the change with what failed: ${THREE}`)

    const turn = (args: string[]) => f.wl(args, { own: false, cwd: f.worktree })
    expect((await turn(COMMIT)).code).toBe(0)
    expect((await turn(['pr', SLUG])).code).toBe(0)
    const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
    expect(body).toContain(
      `- [ ] ${THREE} — failed, and the person took the change: Two spaces are enough for us.`,
    )
    expect(body).toContain(`- [x] ${EVERY}`)
    const { out } = await f.wl(['log', SLUG])
    expect(out).toContain('The person took the change with a reserved check that failed')
    expect(JSON.parse((await f.wl(['view', '--json'])).out).work[0].reserved).toContainEqual({
      rule: THREE,
      passed: false,
      accepted: 'Two spaces are enough for us.',
    })
    expect(JSON.stringify(readRun(f.store, f.id))).not.toContain(MARK)
  })

  it('asks again after another edit', async () => {
    const f = await spent()
    await f.wl([...RESERVE, '--accept', 'Enough.'])
    f.solve(`${SOLUTIONS.pairs}// later\n`)
    expect((await f.check()).code).toBe(1)
    expect((await f.wl(COMMIT, { own: false, cwd: f.worktree })).code).toBe(3)
  })
})
