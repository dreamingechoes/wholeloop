// What a trial says of a grant afterwards (#688). It is about one grant, some settings and one version, and
// a team can ask for one before a grant goes further than a draft.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  grantPrint,
  keepRehearsal,
  settingsPrint,
  standingLine,
} from '../../src/rehearse/record.js'
import { repositoryStatePath } from '../../src/state/store.js'
import { VERSION } from '../../src/version.js'
import { EXPOSED, PLAN, person } from './fixture.js'

const NOW = Date.parse('2027-03-05T10:00:00.000Z')
const RESULT = { version: VERSION, passed: true, seconds: 3, at: '2027-03-05T08:00:00.000Z' }
const situation = {
  ...{ id: 'whole', title: 'A task', goes: [], stops: [], expected: 'one', happened: 'one' },
  ...{ passed: true, seconds: 1 },
}

/** A person with an active policy and a good trial of it, which was not worth playing for this. */
async function tried(options = EXPOSED) {
  const f = await person()
  const granted = await f.policy(['grant', '--without-walls', ...options], {
    line: async () => 'y',
  })
  expect(granted.code, granted.err).toBe(0)
  const place = { root: f.repo, store: f.store, env: f.env }
  const keep = (over: object = {}) => {
    const policy = f.stored()
    if (!policy) throw new Error('There is no policy.')
    const prints = { grant: grantPrint(policy), settings: settingsPrint(place) }
    keepRehearsal(place, { ...RESULT, ...prints, situations: [situation], ...over })
  }
  const show = async () => {
    const { out } = await f.policy(['show', '--json'], {
      clock: { now: () => NOW, async sleep() {} },
    })
    return JSON.parse(out).rehearsal
  }
  return { ...f, keep, show }
}

it('says what changed since the trial', async () => {
  const f = await tried()
  expect(await f.show()).toBeUndefined()
  f.keep()
  const good = { at: RESULT.at, passed: true, as: 1, of: 1, changed: [] }
  expect(await f.show()).toEqual(good)
  await f.set('set', 'terminal', 'plain')
  expect(await f.show()).toEqual(good)
  await f.set('set', 'review-minimum', '9')
  expect(await f.show()).toEqual({ ...good, changed: ['settings'] })
  await f.set('set', 'review-minimum', '8')
  // The same grant given again is the same one, whatever its dates are.
  await f.policy(['grant', '--without-walls', ...EXPOSED, '--expires', '3'], {
    line: async () => 'y',
  })
  expect(await f.show()).toEqual(good)
  await f.policy(['grant', '--without-walls', ...EXPOSED.slice(0, -1), 'search=60'], {
    line: async () => 'y',
  })
  expect(await f.show()).toEqual({ ...good, changed: ['grant'] })
  f.keep({ version: '0.0.1' })
  expect(await f.show()).toEqual({ ...good, changed: ['version'] })
  writeFileSync(repositoryStatePath(f.store, 'rehearsal', f.repo), '{')
  expect(await f.show()).toBeUndefined()
})

const at = RESULT.at
it.each([
  [null, 'Not tried yet. See it act in an invented project with wl policy rehearse.'],
  [{ at, passed: true, as: 8, of: 8, changed: [] }, 'Tried today, 8 of 8 as it should.'],
  [
    { at: '2027-03-04T23:00:00.000Z', passed: false, as: 7, of: 8, changed: [] },
    'Tried yesterday, 7 of 8 as it should.',
  ],
  [
    { at, passed: false, as: 8, of: 8, changed: [] },
    'Tried today, 8 of 8 as it should, and a command of yours did not answer.',
  ],
  [
    {
      at: '2027-02-01T00:00:00.000Z',
      passed: true,
      as: 8,
      of: 8,
      changed: ['settings', 'version'],
    },
    'Tried on 2027-02-01, 8 of 8 as it should. But the settings and the version of wl changed since then, so try it again with wl policy rehearse.',
  ],
] as const)('says it in one line: %j', (standing, line) => {
  const given = standing && { ...standing, changed: [...standing.changed] }
  expect(standingLine(given, NOW)).toBe(line)
})

it('refuses a grant beyond a draft without a good trial, when the settings ask for one', async () => {
  const f = await tried()
  const grant = (options: string[]) =>
    f.policy(['grant', '--without-walls', ...options], { line: async () => 'y' })
  await f.invoke(['config', 'set', 'policy-rehearsal', 'require'])
  // What ends before the pull request is ready does not need one.
  expect((await grant(PLAN)).code).toBe(0)
  const refused = async (why: string) => {
    const before = f.stored()
    const { code, err } = await grant(EXPOSED)
    expect([code, f.stored()]).toEqual([3, before])
    expect(err).toContain(why)
    expect(err).toContain(`wl policy rehearse --without-walls ${EXPOSED.join(' ')}`)
  }
  await refused('nobody has tried it here')
  f.keep()
  await refused('the grant changed since then')
  await f.set('set', 'policy-rehearsal', 'offer')
  // A person cannot take away what the repository asks for.
  await refused('the grant changed since then')
})
