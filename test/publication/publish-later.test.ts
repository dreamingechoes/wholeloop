// A published plan follows its revisions, leaves what the team wrote and reaches the work itself.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workFrom } from '../../src/factory/work.js'
import { parseSpec } from '../../src/plan/spec.js'
import { trackerCriteria } from '../../src/plan/tracker-criteria.js'
import type { Policy } from '../../src/policy/policy.js'
import { appendEvent } from '../../src/state/store.js'
import { run as git, tempDir } from '../helpers/temp.js'
import { CONFIRM, DIGEST, fixture, HOSTS, NAME, plan, SIGNUP } from './publish-fixture.js'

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

it('gives the issues the shape of the team, and stops at a template that is not there', async () => {
  const f = await fixture()
  const file = join(f.repo, 'issue.md')
  writeFileSync(file, '## Acceptance criteria\n\n## Definition of done\n- [ ] The guide says it.\n')
  const set = await f.wl(['config', 'set', 'issue-template', 'issue.md'])
  expect(set.code, set.err).toBe(0)
  await f.published()
  const { issues, milestones } = f.remote()
  for (const { body } of issues)
    expect(body).toMatch(/## Acceptance[\s\S]+## Definition of done\n- \[ \]/)
  expect(milestones[0]?.body).not.toContain('Definition of done')
  expect((await f.publish('--create')).out).toContain('Everything is already there.')
  rmSync(file)
  const stopped = await f.publish()
  expect(stopped.code).toBe(3)
  expect(stopped.err).toContain('The issue template issue.md cannot be used')
  expect(stopped.err).toContain('issue-template')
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
