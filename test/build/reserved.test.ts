// Checks that whoever builds a change never receives (#682).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readRun } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import {
  EVERY,
  MARK,
  prepareReserved,
  RULES,
  reservedPlan,
  rule,
  SOLUTIONS,
  THREE,
} from './reserved-fixture.js'

const COMMIT = ['build', 'commit', SLUG, '--message', 'fix: collapse spaces in titles']

describe('wl plan reserve', () => {
  it('opens the folder once, and says what is not secret', async () => {
    const f = await reservedPlan()
    const first = await f.wl(['plan', 'reserve', SLUG])
    expect(first.out).toContain(`Reserved checks of ${SLUG}: ${f.folder}`)
    expect(first.out).toContain('They are not secret on this machine')
    const second = await f.wl(['plan', 'reserve', SLUG])
    expect(second.out).not.toContain('not secret')
    // Without a rule there is nothing to approve again.
    expect(JSON.parse((await f.wl(['plan', 'reserve', SLUG, '--json'])).out)).toMatchObject({
      schema: 'wholeloop/plan-reserve@1',
      rules: [],
      approved: true,
    })
    expect((await f.wl(['plan', 'reserve', SLUG, '--check'])).code).toBe(1)
    expect((await f.wl(['plan', 'reserve', SLUG, '--last'])).out).toContain('have not run yet')
  })

  it('works only in the own terminal of the person', async () => {
    const f = await reservedPlan()
    for (const more of [[], ['--check'], ['--last'], ['--json']]) {
      const refused = await f.wl(['plan', 'reserve', SLUG, ...more], {
        own: false,
        env: { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'one' },
      })
      expect(refused.code).toBe(3)
    }
    expect(existsSync(f.folder)).toBe(false)
  })

  it('says what each rule does on the code of today', async () => {
    const f = await reservedPlan()
    await f.reserve(
      `${RULES}- [ ] A title without spaces stays — checked by command "node reserved/same.js"\n- [ ] One without a file — checked by command "node reserved/lost.js"\n`,
    )
    f.put('same.js', rule('a', 'a'))
    const seen = await f.wl(['plan', 'reserve', SLUG, '--check'])
    expect(seen.code).toBe(1)
    expect(seen.out).toContain(`✓ ${EVERY}: fails today`)
    expect(seen.out).toContain('- A title without spaces stays: passes today')
    expect(seen.out).toContain(
      '? One without a file: no answer, because reserved/lost.js is not there',
    )
    const last = await f.wl(['plan', 'reserve', SLUG, '--last'])
    expect(last.out).toContain('the code of today')
    expect(last.out).toContain(`${MARK} looks at the title`)
    expect(
      JSON.parse((await f.wl(['plan', 'reserve', SLUG, '--check', '--json'])).out).today,
    ).toContainEqual({ rule: EVERY, status: 'fails' })
  })

  it('does not take a rule that no command checks, or one that is there twice', async () => {
    const f = await reservedPlan()
    await f.reserve(
      `${RULES}${RULES.split('\n')[0]}\n- [ ] It looks right — checked by the person\n`,
    )
    const problems = await f.wl(['plan', 'reserve', SLUG, '--check'])
    expect(problems.err).toContain(`"${EVERY}" is there twice.`)
    expect(problems.err).toContain('"It looks right" needs — checked by command')
    expect((await f.wl(['plan', 'check', SLUG])).code).toBe(1)
    expect((await f.wl(['plan', 'approve', SLUG])).code).toBe(3)
  })
})

describe('the approval of reserved checks', () => {
  it('asks again when one is added, changed or removed, and names it only to the person', async () => {
    const f = await reservedPlan()
    await f.reserve()
    const refused = await f.wl(['build', 'start', SLUG], { own: false })
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('are not the ones that its approval saw')
    // What nobody was shown cannot be approved.
    expect((await f.wl(['plan', 'approve', SLUG])).code).toBe(3)
    const session = await f.wl(['plan', 'check', SLUG], {
      own: false,
      env: { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'one' },
    })
    expect(session.out).toContain('Reserved checks: 2. Since the approval: 2 added')
    expect(session.out).not.toContain(EVERY)
    const own = await f.wl(['plan', 'check', SLUG])
    expect(own.out).toContain(`- added: ${EVERY}`)
    expect(own.out).not.toContain(MARK)
    f.put(`${MARK}-three.js`, rule('a    b', 'a b'))
    expect((await f.wl(['plan', 'approve', SLUG])).err).toContain('has changed since it was shown')
    await f.approve()
    expect(f.state()).toMatchObject({ phase: 'approved', reserved: { count: 2 } })
    expect((await f.wl(['plan', 'approve', SLUG])).out).toContain('already approved')

    f.put(`${MARK}-three.js`, rule('a   b', 'a b'))
    f.put('reserved.md', `${RULES.split('\n')[1]}\n`)
    const changed = await f.wl(['plan', 'check', SLUG])
    expect(changed.out).toContain('Since the approval: 1 changed, 1 removed')
    expect(changed.out).toContain(`- changed: ${THREE}`)
    expect(changed.out).toContain(`- removed: ${EVERY}`)
    f.put('reserved.md', '')
    await f.approve()
    expect(f.state()?.reserved).toBeUndefined()
    expect((await f.wl(['build', 'start', SLUG], { own: false })).code).toBe(0)
  })

  it('takes back a result that a new rule did not see, and keeps the attempts', async () => {
    const f = await reservedPlan()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.pairs)
    expect((await f.check()).code).toBe(0)
    await f.reserve()
    for (const args of [COMMIT, ['check', '--for', SLUG]]) {
      const refused = await f.wl(args, { own: false, cwd: f.worktree })
      expect([refused.code, refused.err]).toEqual([3, expect.stringContaining('its approval saw')])
    }
    const finish = await f.wl(['build', 'finish', SLUG, '--json'], { own: false, cwd: f.worktree })
    expect(JSON.parse(finish.out)).toMatchObject({ passed: false, next: null })
    await f.approve()
    expect(f.state()).toMatchObject({ phase: 'building', attempts: 1, lastCheck: null })
    expect((await f.check()).code).toBe(1)
    expect(f.state()?.attempts).toBe(2)
  })
})

describe('reserved checks of a build', () => {
  it('stop two wrong solutions that pass everything else, and let the right one through', async () => {
    const f = await reservedPlan()
    await f.reserve()
    await f.approve()
    await f.wl(['config', 'set', 'reserved-rounds', '3', '--user'])
    const said: string[] = []
    const turn = async (args: string[], cwd = f.worktree) => {
      const result = await f.wl(args, { own: false, cwd })
      said.push(result.out, result.err)
      return result
    }
    expect((await turn(['build', 'start', SLUG, '--limit', '4'], f.repo)).code).toBe(0)
    f.solve(SOLUTIONS.first)
    const first = await turn(['check', '--for', SLUG])
    expect(first.code).toBe(1)
    expect(first.out).toContain(`Reserved checks: 2 of 2 failed.\n  ✗ ${EVERY}\n  ✗ ${THREE}`)
    expect(first.out).toContain('Attempt 1 of 4 failed: a reserved check failed.')
    f.solve(SOLUTIONS.pairs)
    const second = JSON.parse((await turn(['check', '--for', SLUG, '--json'])).out)
    expect(second).toMatchObject({ passed: false, reserved: { count: 2, failed: [THREE] } })
    expect(second.criteria.every(({ status }: { status: string }) => status === 'passed')).toBe(
      true,
    )
    const refused = await turn(COMMIT)
    expect(refused.err).toContain(`but a reserved one did not: ${THREE}`)
    // The person sees why.
    const last = await f.wl(['plan', 'reserve', SLUG, '--last'])
    expect(last.out).toContain(`✗ ${THREE}: failed`)
    expect(last.out).toContain(`node reserved/${MARK}-three.js`)

    f.solve(SOLUTIONS.right)
    expect((await turn(['check', '--for', SLUG])).out).toContain('Reserved checks: 2 passed.')
    // An edit after it asks for them again.
    writeFileSync(join(f.worktree, 'titles.js'), `${SOLUTIONS.right}// later\n`)
    expect((await turn(COMMIT)).err).toContain('Files changed after the last check')
    expect((await turn(['check', '--for', SLUG])).code).toBe(0)
    expect((await turn(['build', 'finish', SLUG])).out).toContain('Reserved checks: 2 passed.')
    expect((await turn(COMMIT)).code).toBe(0)
    expect((await turn(['pr', SLUG])).code).toBe(0)
    for (const args of [
      ['status', '--json'],
      ['log', SLUG, '--json'],
      ['log', SLUG, '--all'],
      ['view', '--json'],
      ['cost', SLUG, '--json'],
      ['next', '--json'],
    ])
      await turn(args)
    const view = JSON.parse((await f.wl(['view', '--json'])).out)
    expect(view.work[0].reserved).toEqual([
      { rule: EVERY, passed: true },
      { rule: THREE, passed: true },
    ])
    // Nothing of the commands, their files or their output leaves the folder of the person.
    const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
    expect(body).toContain(`### Checks that the builder did not see\n- [x] ${EVERY}`)
    const events = readRun(f.store, f.id)
    for (const text of [...said, body, JSON.stringify(events)]) expect(text).not.toContain(MARK)
    expect(existsSync(join(f.worktree, 'reserved'))).toBe(false)
  })

  it('never take a rule without an answer as passed, and use no attempt for it', async () => {
    const f = await reservedPlan()
    await f.reserve(
      `- [ ] ${EVERY} — checked by command "node reserved/${MARK}-every.js"\n- [ ] ${THREE} — checked by command "${MARK}-tool"\n`,
    )
    await f.approve()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.right)
    const missing = await f.check()
    expect(missing.code).toBe(1)
    expect(missing.out).toContain('Reserved checks: 1 of 2 had no answer.')
    expect(missing.out).toContain('No attempt was used.')
    expect(missing.out).not.toContain(MARK)
    expect(f.state()).toMatchObject({ attempts: 0, lastCheck: null })
    expect((await f.wl(['plan', 'reserve', SLUG, '--last'])).out).toContain(
      `because ${MARK}-tool was not found`,
    )
    f.put('reserved.md', `- [ ] ${THREE} — checked by command "sleep 600"\n`)
    await f.approve()
    const slow = await f.check('--timeout', '3', '--json')
    expect(JSON.parse(slow.out)).toMatchObject({
      passed: false,
      reservedUnable: expect.stringContaining('1 of 1 had no answer'),
    })
    expect((await f.wl(['plan', 'reserve', SLUG, '--last'])).out).toContain(
      'it did not end in 3 seconds',
    )
    // One that fails is an answer, although another one has none.
    f.put('reserved.md', `${RULES}- [ ] Lost — checked by command "${MARK}-tool"\n`)
    await f.approve()
    f.solve(SOLUTIONS.pairs)
    expect((await f.check()).out).toContain('Reserved checks: 1 of 3 failed.')
    expect(f.state()?.attempts).toBe(1)
  })

  it('say nothing when the repository has a file with the name of one of them', async () => {
    const f = await prepareReserved({ [`reserved/${MARK}-every.js`]: '// of the project\n' })
    await f.reserve()
    const seen = await f.wl(['plan', 'reserve', SLUG, '--check'])
    expect(seen.code).toBe(1)
    expect(seen.out).toContain('Give yours another name')
  })

  it('run where the project runs, with only the copy there', async () => {
    const f = await reservedPlan()
    const log = join(f.bin, 'folders')
    // It refuses any folder of the records, as a container that never received them.
    const wrapper = `ls "$WHOLELOOP_WORKTREE" >> ${log}; case "$WHOLELOOP_WORKTREE$WHOLELOOP_COMMAND" in *runs/*) exit 9 ;; esac; cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"`
    await f.wl(['config', 'bind', 'run.project', 'command', wrapper, '--user'])
    await f.reserve()
    await f.approve()
    await f.wl(['build', 'start', SLUG], { own: false })
    f.solve(SOLUTIONS.right)
    expect((await f.check()).out).toContain('Reserved checks: 2 passed.')
    expect(readFileSync(log, 'utf8')).toContain('reserved')
    // The reason of an environment that does not start is enough, without what it was asked to run.
    const broken = `case "$WHOLELOOP_COMMAND" in *${MARK}*) echo "$WHOLELOOP_COMMAND"; echo offline > "$WHOLELOOP_WRAPPER_ERROR"; exit 1 ;; esac; cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"`
    await f.wl(['config', 'bind', 'run.project', 'command', broken, '--user'])
    const down = await f.check()
    expect(down.code).toBe(3)
    expect(down.err).toContain('offline')
    expect(`${down.out}${down.err}`.replaceAll(broken, '')).not.toContain(MARK)
    expect(f.state()?.attempts).toBe(1)
  })

  it('leave no copy behind', async () => {
    const f = await reservedPlan()
    await f.reserve()
    await f.wl(['plan', 'reserve', SLUG, '--check'])
    expect(readdirSync(join(f.repo, '.git')).includes('worktrees')).toBe(false)
  })
})
