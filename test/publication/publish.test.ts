// Publishing a plan creates what the person was shown, once, on a scripted GitHub and GitLab.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { workFrom } from '../../src/factory/work.js'
import { parseSpec } from '../../src/plan/spec.js'
import { trackerCriteria } from '../../src/plan/tracker-criteria.js'
import type { Policy } from '../../src/policy/policy.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { run as git, repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const NAME = 'launch-newsletter'
const SIGNUP = '- [ ] signup-form (feat): Readers can subscribe from any post.'
const CONFIRM = '- [ ] confirm-email (feat): New subscribers confirm their address.'
const DIGEST = '- [ ] weekly-digest (feat): Subscribers get a weekly digest.'
const plan = (slices: string[], goal = 'Readers can follow new posts by email.') => `---
slug: ${NAME}
type: initiative
status: draft
---
# Launch a newsletter

${prdFields('Readers have asked for email updates.', 'Readers can receive updates by email.')}
## Goal
${goal}

## Slices
${slices.join('\n')}

## Out of scope
- Paid subscriptions.

## Open questions
`

interface Item {
  number: number
  title: string
  body: string
  url: string
  milestone?: number
}
const HOSTS = {
  github: { cli: 'gh', origin: 'https://github.com/example/fixture.git' },
  gitlab: { cli: 'glab', origin: 'https://gitlab.invalid/group/subgroup/fixture.git' },
} as const
type Host = keyof typeof HOSTS

function project({ repo, store, bin }: { repo: string; store: string; bin: string }) {
  const env = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: store,
    WHOLELOOP_HOME: store,
  }
  const wl = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(repo, { ...env, ...extra })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const publish = (...args: string[]) => wl(['plan', 'publish', NAME, ...args])
  const remote = (): { milestones: Item[]; issues: Item[] } =>
    existsSync(join(bin, 'project.json'))
      ? JSON.parse(readFileSync(join(bin, 'project.json'), 'utf8'))
      : { milestones: [], issues: [] }
  const write = (text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', NAME, 'initiative.md'), text)
  return {
    repo,
    store,
    bin,
    wl,
    publish,
    remote,
    write,
    /** Changes what the team has on the host. */
    edit(change: (now: ReturnType<typeof remote>) => void) {
      const now = remote()
      change(now)
      writeFileSync(join(bin, 'project.json'), JSON.stringify(now))
    },
    fail: (when: 'before' | 'after') => writeFileSync(join(bin, 'fail'), when),
    async revise(text: string) {
      write(text)
      const approved = await wl(['plan', 'approve', NAME])
      expect(approved.code, approved.err).toBe(0)
    },
    state() {
      const found = findRun(store, repo, NAME)
      if (!found) throw new Error('no initiative')
      return found
    },
    async published() {
      expect((await publish()).code).toBe(0)
      const done = await publish('--create')
      expect(done.code, done.err).toBe(0)
      return done
    },
  }
}

async function prepare(host: Host) {
  const { cli, origin } = HOSTS[host]
  const folders = { repo: tempRepo(), store: tempDir(), bin: tempDir() }
  git(folders.repo, 'git', ['remote', 'add', 'origin', origin])
  writeExecutable(join(folders.bin, cli), readFileSync('test/fixtures/plan-host.mjs', 'utf8'))
  const f = project(folders)
  await f.wl(['plan', 'start', NAME, '--type', 'initiative', 'Readers follow posts by email'])
  await f.revise(plan([SIGNUP, CONFIRM, DIGEST]))
  return folders
}
const fixtures = {
  github: repeatFixture(
    () => prepare('github'),
    ({ repo, store, bin }) => [repo, store, bin],
  ),
  gitlab: repeatFixture(
    () => prepare('gitlab'),
    ({ repo, store, bin }) => [repo, store, bin],
  ),
}
const fixture = async (host: Host = 'github') => project(await fixtures[host]())

const visible = (body: string) => body.replace(/^<!--.*-->\n|\n<!--.*-->$/g, '')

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

it('follows a revision, and leaves alone what the team edited', async () => {
  const f = await fixture()
  await f.published()
  f.edit(({ issues }) => {
    const [first, second] = issues
    if (!first || !second) throw new Error('no issues')
    first.body = `Assigned to the web team.\n\n${first.body.replace('- [ ]', '- [x]')}`
    second.body = second.body.replace('confirm their address', 'confirm it')
  })
  await f.revise(
    plan([
      '- [ ] signup-form (feat): Readers can subscribe from every page.',
      '- [ ] confirm-email (feat): New subscribers confirm by email.',
      '- [ ] unsubscribe-link (feat, after signup-form): Subscribers can leave.',
    ]),
  )
  const shown = JSON.parse((await f.publish('--json')).out)
  expect(shown.items).toMatchObject([
    { action: 'keep' },
    { slice: 'signup-form', action: 'update' },
    { slice: 'confirm-email', action: 'leave', reason: expect.stringContaining('edited') },
    { slice: 'unsubscribe-link', action: 'create' },
  ])
  const digest = f.remote().issues[2]
  expect(shown.dropped).toEqual([
    { slice: 'weekly-digest', title: digest?.title, url: digest?.url },
  ])
  const before = f.remote()
  const done = await f.publish('--create')
  expect(done.code, done.err).toBe(0)
  expect(done.out).toContain(`weekly-digest: ${digest?.url}`)
  const { issues } = f.remote()
  expect(issues).toHaveLength(4)
  expect(issues[0]).toMatchObject({ title: 'Readers can subscribe from every page' })
  expect(issues[0]?.body).toMatch(/^Assigned to the web team\./)
  expect(issues.slice(1, 3)).toEqual(before.issues.slice(1, 3))
  expect(issues[3]?.body).toContain('- #11')
})

it('updates the milestone after a revision, unless somebody edited it', async () => {
  const f = await fixture()
  await f.published()
  await f.revise(plan([SIGNUP, CONFIRM, DIGEST], 'Readers get each post by email.'))
  await f.publish()
  const revised = JSON.parse((await f.publish('--create', '--json')).out)
  expect(revised.items[0]).toMatchObject({ action: 'update' })
  expect(f.remote().milestones[0]?.body).toMatch(/^Readers get each post by email\./)
  f.edit(({ milestones: [milestone] }) => {
    if (milestone) milestone.body += '\n\nDue before the summer.'
  })
  await f.revise(plan([SIGNUP, CONFIRM, DIGEST], 'Readers get the best posts by email.'))
  const { items } = JSON.parse((await f.publish('--json')).out)
  expect(items[0]).toMatchObject({ action: 'leave', reason: expect.stringContaining('edited') })
})

it('keeps the recorded issue when somebody copies one with its mark', async () => {
  const f = await fixture()
  await f.published()
  f.edit((now) => {
    const [first] = now.issues
    if (first) now.issues.unshift({ ...first, number: 5 })
  })
  expect((await f.publish('--create')).out).toContain('Everything is already there.')
})

it('names an issue that was deleted and a milestone title that is taken', async () => {
  const f = await fixture()
  await f.published()
  f.edit((now) => {
    now.issues = now.issues.slice(1)
  })
  const shown = JSON.parse((await f.publish('--json')).out)
  expect(shown.items[1]).toMatchObject({ action: 'leave', reason: 'it is no longer there' })
  f.edit((now) => {
    now.issues = []
    for (const milestone of now.milestones) Object.assign(milestone, { number: 77, body: 'Ours.' })
  })
  await f.publish()
  const taken = await f.publish('--create')
  expect(taken.code).toBe(3)
  expect(taken.err).toContain('already a milestone named “Launch a newsletter”')
  expect(f.remote().issues).toEqual([])
})

it('leaves out merged work, and names the paths that would reach the team', async () => {
  const f = await fixture()
  await f.revise(plan([SIGNUP, CONFIRM, DIGEST], 'Follow the notes in ~/plans/mail.md by email.'))
  appendEvent(f.store, 'signup-form-fixture', f.repo, {
    type: 'plan.started',
    slug: 'signup-form',
    partOf: { run: f.state().id, slug: NAME },
  })
  appendEvent(f.store, 'signup-form-fixture', f.repo, {
    type: 'pr.merged',
    url: 'https://github.com/example/fixture/pull/1',
    number: 1,
    commit: 'abcdef1234567890',
    mergedAt: '2026-12-08T10:00:00Z',
  })
  const { out } = await f.publish()
  expect(out).toContain('the milestone: ~/plans/mail.md')
  expect(out).not.toContain('Issue of signup-form')
  expect(out).not.toContain('Waits for\n- #<signup-form>')
})

describe('through another tracker', () => {
  const bind = (f: Awaited<ReturnType<typeof fixture>>, channel: string, source: string) =>
    f.wl(['config', 'bind', 'tasks.track', channel, source])
  const files = (f: Awaited<ReturnType<typeof fixture>>) =>
    join(f.repo, '.wholeloop', 'work', NAME, 'publish')

  it('gives a command the file and the same key in every attempt, and records its link', async () => {
    const f = await fixture()
    const log = join(f.bin, 'tasks')
    const command = `printf '%s %s\\n' "$WHOLELOOP_TASK_KEY" "$(head -1 "$WHOLELOOP_TASK_FILE")" >> ${log}; if [ -e ${log}.stop ] && [ "$(wc -l < ${log})" -gt 1 ]; then exit 1; fi; echo created; echo "https://tracker.invalid/$(basename "$WHOLELOOP_TASK_FILE" .md)"`
    expect((await bind(f, 'command', command)).code).toBe(0)
    writeFileSync(`${log}.stop`, '')
    expect((await f.publish()).out).not.toContain('Milestone')
    const stopped = await f.publish('--create')
    expect(stopped.code).toBe(3)
    expect(stopped.err).toContain('Published 1 of 3')
    rmSync(`${log}.stop`)
    expect((await f.publish('--create')).code).toBe(0)
    const sent = readFileSync(log, 'utf8').trim().split('\n')
    const { id, publication } = f.state()
    expect(sent.map((line) => line.split(' ')[0])).toEqual([
      `${id}:slice:signup-form`,
      `${id}:slice:confirm-email`,
      `${id}:slice:confirm-email`,
      `${id}:slice:weekly-digest`,
    ])
    expect(sent[0]).toContain('# Readers can subscribe from any post')
    expect(publication?.milestone).toBeUndefined()
    expect(publication?.issues).toMatchObject([
      { url: 'https://tracker.invalid/signup-form', evidence: 'observed' },
      { url: 'https://tracker.invalid/confirm-email' },
      { url: 'https://tracker.invalid/weekly-digest' },
    ])
    const text = readFileSync(join(files(f), 'confirm-email.md'), 'utf8')
    expect(text).toContain('## Waits for\n- https://tracker.invalid/signup-form')
    expect(text).not.toContain('<!--')
    expect((await f.publish('--create')).out).toContain('Everything is already there.')
    expect(existsSync(join(f.bin, 'calls'))).toBe(false)
  })

  it('does not record a command that prints no link', async () => {
    const f = await fixture()
    await bind(f, 'command', 'echo done')
    await f.publish()
    const refused = await f.publish('--create')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('did not print a link')
    expect(f.state().publication).toBeUndefined()
  })

  it.each(['client-tool', 'repository-skill', 'person'])(
    'prepares files for a %s and does not call them created',
    async (channel) => {
      const f = await fixture()
      expect((await bind(f, channel, 'team.tasks')).code).toBe(0)
      await f.publish()
      expect(existsSync(files(f))).toBe(false)
      const done = await f.publish('--create')
      expect(done.code, done.err).toBe(0)
      expect(done.out).toContain('Nothing was created there.')
      expect(readdirSync(files(f)).sort()).toEqual([
        'confirm-email.md',
        'signup-form.md',
        'weekly-digest.md',
      ])
      expect(f.state().publication?.issues.map(({ evidence }) => evidence)).toEqual(
        Array(3).fill('prepared'),
      )
      expect((await f.wl(['status', NAME])).out).toContain('(prepared, not created)')
      // What somebody completed by hand is not written over.
      const file = join(files(f), 'signup-form.md')
      writeFileSync(file, `${readFileSync(file, 'utf8')}\nOwner: the web team.\n`)
      const { items } = JSON.parse((await f.publish('--json')).out)
      expect(items.map(({ action }: { action: string }) => action)).toEqual([
        'leave',
        'keep',
        'keep',
      ])
    },
  )
})

it('starts a slice from its issue, and closes it from the commit and the pull request', async () => {
  const f = await fixture()
  writeFileSync(
    join(f.repo, '.wholeloop', 'config.json'),
    JSON.stringify({ worktrees: 'off', checks: [{ name: 'test', command: 'true' }] }),
  )
  git(f.repo, 'git', ['add', '.wholeloop/config.json'])
  git(f.repo, 'git', ['commit', '--quiet', '-m', 'settings'])
  const remote = join(tempDir(), 'origin.git')
  git(f.repo, 'git', ['clone', '--quiet', '--bare', f.repo, remote])
  git(f.repo, 'git', ['config', `url.${remote}.insteadOf`, HOSTS.github.origin])
  await f.published()
  const [issue] = f.remote().issues
  if (!issue) throw new Error('no issue')

  // The factory reads the same issue as this slice, with criteria that a policy can check.
  const item = { id: '11', title: issue.title, body: issue.body, url: issue.url }
  const grant = { kinds: ['feat'] } as unknown as Policy
  expect(workFrom(item, grant, f.repo, f.store, false)).toEqual({
    kind: 'feat',
    slug: 'signup-form',
    initiative: NAME,
    slice: 'signup-form',
  })
  const criterion = 'Readers can subscribe from any post.'
  expect(trackerCriteria(item, parseSpec('')).written).toEqual([criterion])

  const started = await f.wl([
    'plan',
    'start',
    'signup-form',
    '--in',
    NAME,
    'Add the form',
    '--json',
  ])
  expect(started.code, started.err).toBe(0)
  expect(JSON.parse(started.out)).toMatchObject({ issue: 11, branch: 'feat/11-signup-form' })
  writeFileSync(
    join(f.repo, '.wholeloop', 'work', 'signup-form', 'spec.md'),
    `---\nslug: signup-form\n---\n# Add the form\n\n## Goal\nReaders can subscribe.\n\n## Acceptance criteria\n- [ ] ${criterion} — checked by command "true"\n\n## Checks\ntest\n\n## Open questions\n`,
  )
  for (const args of [
    ['plan', 'approve', 'signup-form'],
    ['build', 'start', 'signup-form'],
  ]) {
    const { code, err } = await f.wl(args)
    expect(code, err).toBe(0)
  }
  writeFileSync(join(f.repo, 'form.txt'), 'A form.\n')
  for (const args of [
    ['check', '--for', 'signup-form'],
    ['build', 'commit', 'signup-form', '--message', 'feat(form): add the form'],
    ['pr', 'signup-form'],
  ]) {
    const { code, out, err } = await f.wl(args)
    expect(code, `${out}\n${err}`).toBe(0)
  }
  expect(git(f.repo, 'git', ['log', '-1', '--format=%B'])).toMatch(/\n\nCloses #11$/)
  expect(readFileSync(join(f.bin, 'body.md'), 'utf8')).toContain('\nCloses #11\n')
})
