// Everything that the factory does outside looks once more just before (#705). Each case takes the grant
// away while the host, a command or a number answers, and nothing may happen after that.
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { finishComment } from '../../src/factory/comment.js'
import { lastLook, OUTSIDE, type Outside } from '../../src/factory/last-look.js'
import { grantedBindings } from '../../src/factory/queue.js'
import { activePolicy, storedPolicy } from '../../src/policy/policy.js'
import { signalsPass } from '../../src/signals/pass.js'
import { saveFactory } from '../../src/state/factory.js'
import { writeRepositoryState } from '../../src/state/store.js'
import { followed } from '../rollout/policy-fixture.js'
import { reported, signalled } from '../signals/fixture.js'
import { recorded } from './board-fixture.js'
import { granted } from './held-ready-fixture.js'
import { broken, merging } from './merge-fixture.js'
import { hooked, revoking } from './outside-fixture.js'

const follow = followed()
const flag = async () => {
  const f = await follow()
  const revoke = join(f.temp, 'revoke')
  await f.bind(
    'flag.checkout',
    `cat "$EXPOSURE_FILE"; if [ -e "${revoke}" ]; then ${revoking({ store: f.store, project: f.repo })}; fi`,
    '--change',
    'echo "{flag} {percent}" >> "$TEMPLATE_RAN"; printf "%s%%" "{percent}" > "$EXPOSURE_FILE"',
  )
  await f.grant()
  return { ...f, revoke: () => writeFileSync(revoke, '') }
}

/** Without a case here, an action does not pass the types, and the first test names it. */
const CASES: Record<Outside, () => Promise<void>> = {
  async merge() {
    const f = await merging()
    await f.pass()
    const host = hooked(f)
    host.when('after', 'mergeQueue', revoking(f))
    const { factory } = await f.pass()
    expect(host.happened()).toBe(true)
    expect(f.asked()).toEqual([])
    expect(f.run().policyMerge).toBeUndefined()
    expect(factory.notes).toContainEqual(
      expect.stringMatching(/was not merged\. Policy .* revoked/),
    )
  },
  async 'merge comment'() {
    const f = await merging()
    await f.pass()
    const host = hooked(f)
    host.when('after', '/pulls/[0-9]+/merge', revoking(f))
    await f.pass()
    expect(f.run().policyMerge?.commit).toBeTruthy()
    expect(f.comments()).toBe('')
  },
  async 'revert draft'() {
    const f = await broken('success')
    const host = hooked(f)
    host.when('after', 'pr list .*--head', revoking(f))
    await f.pass()
    expect(host.happened()).toBe(true)
    expect(f.git('ls-remote', 'origin', 'refs/heads/wl/revert-*')).toBe('')
    const { policyMerge } = f.run()
    expect([policyMerge?.broke, policyMerge?.revert, policyMerge?.notReverted]).toEqual([
      ...[true, undefined, undefined],
    ])
    // The person grants it again, and it goes on from there.
    await f.grant()
    await f.pass()
    expect(f.run().policyMerge?.revert).toBeTruthy()
  },
  async revert() {
    const f = await broken('success', '--revert')
    await f.pass()
    const host = hooked(f)
    // The last answer before the draft would be marked ready.
    host.when('after', 'mergeStateStatus', revoking(f))
    await f.pass()
    expect(host.happened()).toBe(true)
    const { revert } = f.run().policyMerge ?? {}
    expect(f.pull(revert?.number ?? 0)).toMatchObject({ isDraft: true, state: 'OPEN' })
    await f.grant()
    // And the last one before the host would be asked for the merge.
    host.when('after', 'mergeQueue', revoking(f))
    await f.pass()
    expect(host.happened()).toBe(true)
    expect(f.asked()).toHaveLength(1)
    expect(f.types()).not.toContain('policy.revert-merging')
    await f.grant()
    await f.pass()
    expect(f.asked()).toHaveLength(2)
  },
  async release() {
    const f = await merging(
      [QUEUE[0]],
      ...['--until', 'released', '--points', 'spec,result,ready,merge,release'],
    )
    f.host({ commits: { default: 'pending' } })
    await f.pass()
    await f.pass()
    f.host({ commits: { default: 'success' } })
    const host = hooked(f)
    host.when('after', '/commits/[0-9a-f]+/check-runs', revoking(f))
    await f.pass()
    expect(host.happened()).toBe(true)
    expect(f.run().phase).toBe('in review')
    expect(f.types()).not.toContain('policy.released')
  },
  async integration() {
    const f = await granted(
      [QUEUE[0]],
      ...['--until', 'integrated', '--integration', 'review/queue'],
      ...['--points', 'spec,result,ready,integrate'],
    )
    const host = hooked(f)
    host.when('after', 'pr view .*isDraft,baseRefName,headRefOid', revoking(f))
    let looks = 0
    await f.watch([f.stop], {
      args: ['--interval', '5'],
      host() {
        looks += 1
        if (looks > 1) f.host('pass')
      },
    })
    expect(host.happened()).toBe(true)
    expect(f.runFor(String(QUEUE[0].number)).integrated).toBeUndefined()
    expect(f.git('rev-parse', 'origin/review/queue')).toBe(f.git('rev-parse', 'origin/main'))
  },
  async flag() {
    const f = await flag()
    f.revoke()
    await f.pass()
    expect([f.asked(), f.exposed()]).toEqual([[], '0%\n'])
  },
  async 'flag back'() {
    const f = await flag()
    await f.pass()
    f.errors('9%')
    f.revoke()
    await f.pass(1)
    expect([f.asked(), f.exposed()]).toEqual([['checkout 10'], '10%'])
  },
  async card() {
    const f = await recorded()
    f.take('titles')
    f.take('exports', { tracker: { id: '8', title: 'Exports', body: '', url: '' } })
    // The command of the first card is what takes its time.
    await f.grant(`${revoking(f)}; ${f.board.command}`)
    await f.move()
    expect(f.board.asked()).toHaveLength(1)
  },
  async task() {
    const f = signalled('github', true)
    f.prints([reported('E-1')])
    await f.bind(
      'app-errors',
      `${revoking({ store: f.store, project: f.repo })}; cat ${f.file('app-errors')}`,
    )
    await f.set('signals.app-errors.when', 'people >= 5')
    await f.set('signals-action', 'create')
    await f.must('config', 'bind', 'tasks.queue', 'command', 'echo "[]"', '--user')
    await f.set('queue-authors', 'anyone')
    await f.must('policy', 'grant', '--without-walls', '--points', 'spec', '--until', 'planned')
    const policy = storedPolicy(f.store, f.repo)
    saveFactory(f.store, f.repo, { phase: 'running', started: '2027-01-12T10:00:00.000Z' })
    const notes: string[] = []
    if (policy) await signalsPass(f.place, policy, f.env, f.time.now, notes)
    expect(f.issues()).toEqual([])
    expect(notes.join('\n')).toContain('was revoked')
  },
  async comment() {
    const f = await recorded()
    const sent = join(f.store, 'sent')
    await f.wl('config', 'bind', 'tasks.comment', 'command', `echo sent >> "${sent}"`, '--user')
    await f.wl('config', 'bind', 'tasks.queue', 'command', 'echo "[]"', '--user')
    await f.wl('config', 'set', 'queue-authors', 'anyone', '--user')
    const grant = () => f.wl('policy', 'grant', '--without-walls', '--points', 'spec', '--comment')
    expect((await grant()).code).toBe(0)
    f.take('titles')
    f.stop('titles')
    // The policy is read, and is taken away before the command starts.
    const given = (then: () => void) => () => {
      const current = activePolicy(f.store, f.root)
      const found = { current, ...grantedBindings(current, f.root, f.store) }
      then()
      return found
    }
    const place = { root: f.root, store: f.store, io: f.io, usage: '', options: {}, notes: f.notes }
    await finishComment(
      { ...place, authorized: given(() => execFileSync('sh', ['-c', revoking(f)])) },
      'titles',
    )
    expect(existsSync(sent)).toBe(false)
    await grant()
    await finishComment({ ...place, authorized: given(() => {}) }, 'titles')
    expect(readFileSync(sent, 'utf8')).toBe('sent\n')
  },
}

describe.concurrent('nothing goes outside once the grant is taken away', () => {
  it('has a case for each action', () => {
    expect(Object.keys(CASES).sort()).toEqual([...OUTSIDE].sort())
  })
  for (const action of OUTSIDE) it(action, CASES[action])
})

describe('the last look', () => {
  const project = async () => {
    const f = await recorded()
    await f.wl('policy', 'grant', '--without-walls', '--points', 'spec')
    const all = {
      ...storedPolicy(f.store, f.root),
      ...{ id: 'policy-1', until: 'integrated', integration: 'next', comment: true, move: 'm' },
      ...{ merge: { limit: 1, revert: true, conditions: [] }, release: { conditions: [] } },
      expose: {
        flags: [{ flag: 'flag.search', limit: 50, read: 'read', change: 'set {percent}' }],
        ...{ wait: 24, conditions: [] },
      },
    }
    const keep = (change: object = {}) =>
      writeRepositoryState(f.store, 'policy', f.root, { ...all, ...change })
    keep()
    const look = (action: Outside, id = 'policy-1') => lastLook(f, { id }, action)
    return { ...f, keep, look }
  }

  it.each(OUTSIDE)(
    'reads the policy, the points of the person and the factory: %s',
    async (action) => {
      const { keep, look, wl, phase, ...f } = await project()
      expect(look(action)).toBeNull()
      expect(look(action, 'policy-0')).toBe('The policy changed')
      keep({ revoked: true })
      expect(look(action)).toBe('Policy policy-1 was revoked')
      keep({ expiresAt: '2026-01-01T00:00:00.000Z' })
      expect(look(action)).toBe('Policy policy-1 expired')
      keep({
        merge: undefined,
        release: undefined,
        expose: undefined,
        comment: false,
        move: undefined,
      })
      const free = ['revert draft', 'merge comment', 'task', 'integration'].includes(action)
      expect(look(action)).toBe(free ? null : 'The policy no longer covers it')
      keep()
      await wl('config', 'set', 'policy-person', 'merge,release,expose', '--user')
      const point = { merge: 'merge', revert: 'merge', release: 'release', flag: 'expose' }[
        action as 'merge'
      ]
      expect(look(action)).toBe(
        point ? `The settings of this repository leave ${point} with a person` : null,
      )
      await wl('config', 'set', 'policy-person', 'none', '--user')
      phase('stopped')
      // Harm goes back whatever happens, and the work that was open ends on its branch.
      const goesOn = ['flag back', 'integration'].includes(action)
      expect(look(action)).toBe(goesOn ? null : 'The factory was stopped')
      expect(lastLook({ ...f, byHand: true }, { id: 'policy-1' }, action)).toBeNull()
    },
  )

  it('is asked by everything that writes on the host', () => {
    const writes = /\bhost\.(?:comment|create|editBody|ready|mergeChange)\(|createIssue\(|\['push'/
    const files = globSync('src/{factory,signals,learn}/**/*.ts')
      .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
      .filter(({ text }) => writes.test(text))
    expect(files.map(({ file }) => file).sort()).toEqual([
      ...['src/factory/after-merge.ts', 'src/factory/integration.ts', 'src/factory/merge.ts'],
      ...['src/factory/revert.ts', 'src/signals/send.ts'],
    ])
    const looks = globSync('src/**/*.ts').flatMap((file) => [
      ...readFileSync(file, 'utf8').matchAll(/'([a-z ]+)'/g),
    ])
    const named = new Set(looks.map(([, action]) => action))
    for (const action of OUTSIDE) expect(named, action).toContain(action)
  })
})
