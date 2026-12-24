// Publishing a plan creates what the person was shown, once, on a scripted GitHub and GitLab.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appendEvent, readRun } from '../../src/state/store.js'
import { tempDir } from '../helpers/temp.js'
import { CONFIRM, fixture, type Item, NAME, plan, SIGNUP, visible } from './publish-fixture.js'

describe.each(['github', 'gitlab'] as const)('on %s', (host) => {
  it('shows everything first, and creates exactly that text', async () => {
    const f = await fixture(host)
    const refused = await f.publish('--create', '--json')
    expect(refused.code).toBe(3)
    expect(JSON.parse(refused.out).refused).toContain('has not seen the text yet')
    const shown = await f.publish('--json')
    expect(shown.code, shown.err).toBe(0)
    expect(f.remote()).toEqual({ milestones: [], issues: [] })
    const preview = JSON.parse(shown.out)
    expect(preview).toMatchObject({ published: false, public: false, paths: [], dropped: [] })
    expect(preview.items.map(({ action }: { action: string }) => action)).toEqual(
      Array(4).fill('create'),
    )
    const done = await f.publish('--create')
    expect(done.code, done.err).toBe(0)
    const { milestones, issues } = f.remote()
    const numbers = new Map(
      issues.map(({ number }, index) => [preview.items[index + 1].slice, number]),
    )
    const expected = preview.items.map(({ title, text }: Item & { text: string }) => ({
      title,
      body: text.replace(/#<([\w-]+)>/g, (_, slice) => `#${numbers.get(slice)}`),
    }))
    expect(
      [...milestones, ...issues].map(({ title, body }) => ({ title, body: visible(body) })),
    ).toEqual(expected)
    // The list of milestones shows the text as it is written, so a mark would be seen there.
    expect(milestones[0]?.body).not.toContain('<!--')
    expect(issues.every(({ body }) => body.startsWith('<!-- wholeloop'))).toBe(true)
    expect(issues[1]?.body).toContain(`## Waits for\n- #${issues[0]?.number}`)
    expect(issues.every(({ milestone }) => milestone === milestones[0]?.number)).toBe(true)
    for (const { url } of [...milestones, ...issues]) expect(done.out).toContain(url)
    // The status of the plan has the same links, and nothing else needs the host again.
    const status = await f.wl(['status', NAME])
    for (const { url } of [...milestones, ...issues]) expect(status.out).toContain(url)
    const again = await f.publish('--create')
    expect(again.code, again.err).toBe(0)
    expect(again.out).toContain('Everything is already there.')
    expect(f.remote()).toEqual({ milestones, issues })
  })

  it('goes on after a failure at any item without creating one twice', async () => {
    const f = await fixture(host)
    await f.publish()
    // Each creation first fails without the item, and then with an item that nobody recorded.
    for (let item = 0; item < 4; item++)
      for (const when of ['before', 'after'] as const) {
        f.fail(when)
        const failed = await f.publish('--create')
        expect(failed.code).toBe(3)
        expect(failed.err).toContain('502')
        const { milestones, issues } = f.remote()
        expect(milestones.length + issues.length).toBe(item + (when === 'after' ? 1 : 0))
        const { publication } = f.state()
        expect((publication ? 1 : 0) + (publication?.issues.length ?? 0)).toBe(item)
      }
    const done = await f.publish('--create')
    expect(done.code, done.err).toBe(0)
    const { milestones, issues } = f.remote()
    expect([milestones.length, issues.length]).toEqual([1, 3])
    expect(f.state().publication).toMatchObject({
      milestone: { number: milestones[0]?.number },
      issues: issues.map(({ number, url }) => ({ number, url, evidence: 'observed' })),
    })
  })

  it('refuses a missing sign-in before it reads or creates anything', async () => {
    const f = await fixture(host)
    for (const args of [[], ['--create']]) {
      const refused = await f.wl(['plan', 'publish', NAME, ...args], { PLAN_HOST_AUTH: 'fail' })
      expect(refused.code).toBe(3)
      expect(refused.err).toMatch(/not signed in[\s\S]*ask the person/)
    }
    expect(f.remote().milestones).toEqual([])
  })
})

it('refuses a plan or a destination that changed since it was shown', async () => {
  const f = await fixture()
  await f.publish()
  await f.revise(plan([SIGNUP, CONFIRM], 'Readers get new posts by email.'))
  const plans = await f.publish('--create')
  expect(plans.code).toBe(3)
  expect(plans.out).toContain('Nothing was published: the plan or its destination changed')
  expect(plans.out).toContain('Readers get new posts by email.')
  const opened = await f.wl(['plan', 'publish', NAME, '--create'], {
    PLAN_HOST_VISIBILITY: 'PUBLIC',
  })
  expect(opened.code).toBe(3)
  expect(opened.out).toContain('The project is public: anyone can read')
  expect(f.remote()).toEqual({ milestones: [], issues: [] })
})

it('publishes only an approved plan, and only for the person', async () => {
  const f = await fixture()
  const cases: [string, Awaited<ReturnType<typeof f.wl>>, RegExp][] = []
  f.write(plan([SIGNUP, CONFIRM]))
  cases.push(['edited', await f.publish(), /changes that are not approved[\s\S]*wl plan approve/])
  await f.wl(['plan', 'start', 'draft-plan', '--type', 'initiative', 'Another goal'])
  cases.push([
    'draft',
    await f.wl(['plan', 'publish', 'draft-plan']),
    /not approved yet[\s\S]*wl plan approve draft-plan/,
  ])
  await f.wl(['plan', 'start', 'one-change', 'Change one thing'])
  cases.push(['change', await f.wl(['plan', 'publish', 'one-change']), /not an initiative/])
  cases.push([
    'policy',
    await f.publish('--create', '--by', 'policy'),
    /Only the person decides[\s\S]*ask the person/,
  ])
  const { id } = f.state()
  appendEvent(f.store, id, f.repo, { type: 'headless.started', client: 'opencode', model: null })
  cases.push([
    'headless',
    await f.wl(['plan', 'publish', NAME, '--create'], {
      WHOLELOOP_HEADLESS: id,
      WHOLELOOP_HEADLESS_STEP: 'plan',
    }),
    /Only the person decides[\s\S]*ask the person/,
  ])
  for (const [name, { code, err }, message] of cases) {
    expect(code, name).toBe(3)
    expect(err, name).toMatch(message)
  }
  // Starting a plan asks for the sign-in, and nothing here may ask the host for more.
  const calls = readFileSync(join(f.bin, 'calls'), 'utf8').trim().split('\n')
  expect(new Set(calls.map((call) => JSON.parse(call).args.join(' ')))).toEqual(
    new Set(['auth status']),
  )
})

it('shows one piece of work, with its place in the plan', async () => {
  const f = await fixture()
  await f.wl(['plan', 'start', 'signup-form', '--in', NAME, 'Add the form'])
  await f.wl(['plan', 'start', 'one-change', 'Change one thing'])
  const slice = await f.wl(['status', 'signup-form'])
  expect(slice.out).toContain(`(slice 1 of 3 of ${NAME})`)
  expect(slice.out).not.toContain('one-change')
  const whole = await f.wl(['status', NAME, '--json'])
  expect(
    JSON.parse(whole.out)
      .runs.map(({ slug }: { slug: string }) => slug)
      .sort(),
  ).toEqual([NAME, 'signup-form'])
  const unknown = await f.wl(['status', 'no-such-work'])
  expect(unknown.code).toBe(3)
  expect(unknown.err).toContain('No work named no-such-work here.')
})

it('waits for an answer that came after the text was shown', async () => {
  const f = await fixture()
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  const said = (at: string) =>
    writeFileSync(
      join(home, 'projects', 'example', 'talk.jsonl'),
      `${JSON.stringify({ type: 'user', timestamp: at, message: { content: 'Yes.' } })}\n`,
    )
  const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' }
  const create = () => f.wl(['plan', 'publish', NAME, '--create'], session)
  said(new Date(Date.now() - 1000).toISOString())
  await f.wl(['plan', 'publish', NAME], session)
  const early = await create()
  expect(early.code).toBe(3)
  expect(early.err).toContain('The person has not answered since they were asked')
  expect(f.remote().milestones).toEqual([])
  const answered = new Date(Date.now() + 1000).toISOString()
  said(answered)
  // The same answer covers the rest when the connection fails.
  f.fail('after')
  expect((await create()).code).toBe(3)
  const done = await create()
  expect(done.code, done.err).toBe(0)
  const events = readRun(f.store, f.state().id).filter(({ type }) => type === 'plan.published')
  expect(events).toHaveLength(4)
  for (const event of events) expect(event).toMatchObject({ heard: 'yes', replyAt: answered })
})
