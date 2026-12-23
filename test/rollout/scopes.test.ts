// Each scope of an initiative is released, measured and decided without waiting for the others (#450).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { NAME, PRD, type ScopedProject, scoped } from '../helpers/scopes.js'

const FIRST = ['signup-form', 'confirm-address']
const lines = (out: string) =>
  out.split('\n').map((line) =>
    line
      .trim()
      .replace(/ {2,}/g, ' ')
      .replace(/ \(for .+\)$/, ''),
  )

async function deliver({ start, release }: ScopedProject, slugs: string[]) {
  for (const slug of slugs) {
    await start(slug)
    const { code, err } = await release(slug)
    expect(code, err).toBe(0)
  }
}

async function widen({ wl, dir }: ScopedProject, scope: string) {
  for (const percent of ['25', '100']) {
    const decided = await wl('rollout', scope, '--decision', 'widen', '--note', `To ${percent}%.`)
    expect(decided.code, decided.err).toBe(0)
    writeFileSync(join(dir, scope), `${percent}%\n`)
    const applied = await wl('rollout', scope, '--applied')
    expect(applied.code, applied.err).toBe(0)
  }
}

const keep = (slug: string) => [
  'learn',
  slug,
  '--no-wait',
  '--decision',
  'keep',
  '--note',
  `${slug} works.`,
]

it('releases, measures and decides one scope while the other is in progress', async () => {
  const f = await scoped()
  const { wl, start, release, store, repo } = f
  // A draft in one scope comes first, and does not hide what the other one waits for.
  const offered = async () => {
    const next = JSON.parse((await wl('next', '--json')).out)
    return [next.slug, ...(next.also ?? []).map(({ command }: { command: string }) => command)]
  }
  await deliver(f, ['signup-form'])
  // One slice of the scope is left, so its rollout cannot start yet either.
  expect(await wl('rollout', 'email-signup')).toMatchObject({
    code: 3,
    err: expect.stringContaining('Missing: confirm-address (not started).'),
  })
  await deliver(f, ['confirm-address'])
  // Its rollout is the step after this one, so it is not offered yet.
  await start('send-digest')
  expect(await offered()).toEqual(['send-digest', expect.stringMatching(/learn confirm-address$/)])
  expect(readRunFile(store, findRun(store, repo, 'signup-form')?.id ?? '', 'release.md')).toContain(
    `Slice 1 of 3 of ${NAME}, in email-signup: Add the form to every post.`,
  )
  expect((await wl('learn', 'confirm-address', '--no-wait')).out).toContain(
    'The learn decision belongs to email-signup after rollout.',
  )
  expect(await wl('rollout', 'weekly-digest')).toMatchObject({
    code: 3,
    err: expect.stringContaining(
      'The rollout starts after every slice of weekly-digest merges. Missing: send-digest (in review).',
    ),
  })
  expect(await wl('learn', 'weekly-digest')).toMatchObject({
    code: 3,
    err: expect.stringContaining('Missing: send-digest (in review).'),
  })
  for (const command of ['rollout', 'learn'])
    expect(await wl(command, NAME)).toMatchObject({
      code: 3,
      err: expect.stringContaining(
        `${NAME} is released in scopes: email-signup, weekly-digest.\nNext: name one of them, such as wl ${command} email-signup.`,
      ),
    })
  expect(await offered()).toEqual(['send-digest', expect.stringMatching(/rollout email-signup$/)])
  await widen(f, 'email-signup')
  expect(await offered()).toEqual(['send-digest', expect.stringMatching(/learn email-signup$/)])
  const status = await wl('status')
  expect(lines(status.out)).toEqual(
    expect.arrayContaining([
      `${NAME} approved initiative, 2 of 3 slices merged; next send-digest (in review)`,
      expect.stringMatching(
        /^email-signup released 2 of 2 slices merged; rollout flag\.email-signup at 100% \(step 2\), complete; Checkpoint D\+0 is due /,
      ),
      'weekly-digest approved 0 of 1 slices merged; next send-digest (in review)',
    ]),
  )

  // Only its own metrics, at a checkpoint that counts from its own full exposure.
  const measured = await wl('learn', 'email-signup', '--json')
  expect(measured.code, measured.err).toBe(0)
  const [checkpoint] = JSON.parse(measured.out).checkpoints.history
  expect(checkpoint.impact.map(({ metric }: { metric: string }) => metric)).toEqual([
    'signup-rate',
    'form-errors',
  ])
  const first = findRun(store, repo, 'email-signup')
  expect(checkpoint.anchor).toBe(first?.rollout?.steps.at(-1)?.at)
  const kept = await wl(...keep('email-signup'))
  expect(kept.code, kept.err).toBe(0)
  expect(kept.out).toContain(`Still open in ${NAME}: weekly-digest.`)
  expect(findRun(store, repo, 'weekly-digest')).toMatchObject({ phase: 'approved', learned: null })
  expect(await offered()).toEqual(['send-digest'])
  expect(lines((await wl('status')).out)).toContainEqual(
    expect.stringMatching(new RegExp(`^${NAME} approved `)),
  )

  expect((await release('send-digest')).code).toBe(0)
  expect(JSON.parse((await wl('next', '--json')).out)).toMatchObject({
    kind: 'learn',
    slug: 'send-digest',
    text: 'send-digest is the last slice of weekly-digest. Learn records it as done so the scope can start rollout.',
  })
  expect((await wl('learn', 'send-digest', '--no-wait')).out).toContain(
    'The learn decision belongs to weekly-digest after rollout.',
  )
  expect(JSON.parse((await wl('next', '--json')).out)).toMatchObject({
    kind: 'release',
    slug: 'weekly-digest',
  })
  await widen(f, 'weekly-digest')
  expect(JSON.parse((await wl('next', '--json')).out)).toMatchObject({
    kind: 'learn',
    slug: 'weekly-digest',
  })
  expect((await wl('learn', 'weekly-digest')).code).toBe(0)
  const last = await wl(...keep('weekly-digest'))
  expect(last.code, last.err).toBe(0)
  expect(last.out).toContain(`Every scope of ${NAME} has its decision. The initiative is done.`)
  expect(lines((await wl('status')).out)).toContainEqual(
    `${NAME} done initiative, 3 of 3 slices merged`,
  )

  // The guardrail they share was read for each one, over its own window.
  const windows = ['email-signup', 'weekly-digest'].map((slug) => {
    const run = findRun(store, repo, slug)
    const read = run?.checkpoints?.history[0]
    if (!read) throw new Error(`no checkpoint for ${slug}`)
    const { window, anchor, impact } = read
    expect(window.start).toBe(anchor)
    expect(impact.map(({ metric }) => metric)).toContain('form-errors')
    expect(
      readRun(store, run?.id ?? '').some(
        (event) =>
          event.type === 'metric.read' &&
          event.report.metric === 'form-errors' &&
          event.period === `${anchor}:D+0`,
      ),
    ).toBe(true)
    return window.start
  })
  expect(windows[0]).not.toBe(windows[1])

  const story = await wl('log', 'email-signup')
  const told = lines(story.out).map((line) => line.replace(/^\d\d:\d\d /, ''))
  expect(
    told.filter((line) => /^(Started|Approved|signup-form|confirm|Decided)/.test(line)),
  ).toEqual([
    `Started as a scope of ${NAME}`,
    'Approved with its initiative, with 2 slices: Readers can subscribe from any post.',
    'signup-form: Merged as abcdef1',
    'confirm-address: Merged as abcdef1',
    'Decided to keep: email-signup works.',
  ])
  expect(story.out).not.toMatch(/digest/)
  expect(readFileSync(join(f.dir, 'weekly-digest'), 'utf8')).toBe('100%\n')
}, 20_000)

it('leaves out the unstarted slices of a dropped scope', async () => {
  const f = await scoped()
  const { wl, start } = f
  await start('signup-form')
  expect(await wl('drop', 'email-signup', 'Not now.')).toMatchObject({
    code: 3,
    err: expect.stringContaining('email-signup has a slice in progress: signup-form.'),
  })
  expect((await f.release('signup-form')).code).toBe(0)
  expect(await wl('drop', 'email-signup', 'Not now.')).toMatchObject({
    code: 3,
    err: expect.stringContaining('weekly-digest comes after email-signup.'),
  })
  const dropped = await wl('drop', 'weekly-digest', 'Nobody asked for it.', '--json')
  expect(dropped.code, dropped.err).toBe(0)
  expect(JSON.parse(dropped.out).leftOut).toEqual(['send-digest'])
  expect((await wl('plan', 'start', 'send-digest', '--in', NAME, 'Send it')).err).toContain(
    'weekly-digest was dropped, and send-digest with it.',
  )
  await deliver(f, ['confirm-address'])
  expect(await wl('drop', 'email-signup', 'Not now.')).toMatchObject({
    code: 3,
    err: expect.stringContaining('there is nothing left to leave out.'),
  })
  expect((await wl('learn', 'confirm-address', '--no-wait')).code).toBe(0)
  await widen(f, 'email-signup')
  expect((await wl('learn', 'email-signup')).code).toBe(0)
  expect((await wl(...keep('email-signup'))).out).toContain('The initiative is done.')
  expect(lines((await wl('status')).out)).toEqual(
    expect.arrayContaining([
      `${NAME} done initiative, 2 of 3 slices merged, 1 dropped`,
      'weekly-digest dropped Nobody asked for it.',
    ]),
  )
  expect(JSON.parse((await wl('next', '--json')).out).kind).toBe('idea')
}, 20_000)

it('drops the open scopes with their initiative', async () => {
  const { wl, store, repo } = await scoped()
  expect((await wl('drop', NAME, 'The site closes.')).out).toContain(
    'Dropped with its scopes: email-signup, weekly-digest.',
  )
  for (const slug of [NAME, 'email-signup', 'weekly-digest'])
    expect(findRun(store, repo, slug)).toMatchObject({
      phase: 'dropped',
      dropReason: 'The site closes.',
    })
})

it('offers the slices of independent scopes together, in the order of the PRD', async () => {
  const { wl, write } = await scoped()
  write(PRD.replace('weekly-digest (after email-signup)', 'weekly-digest'))
  expect((await wl('plan', 'approve', NAME)).code).toBe(0)
  const next = JSON.parse((await wl('next', '--json')).out)
  expect(next).toMatchObject({
    slug: 'signup-form',
    text: `Slice 1 of 3 of ${NAME}, in email-signup, is next: Add the form to every post.`,
  })
  expect(next.also.map(({ slug }: { slug: string }) => slug)).toEqual(['send-digest'])
  await expect(wl('status')).resolves.toMatchObject({
    out: expect.stringContaining('next signup-form, send-digest'),
  })
})

it('asks for a decision on a scope that has neither a flag nor checkpoints', async () => {
  const f = await scoped()
  const { wl, write } = f
  write(
    PRD.replace('Checkpoints: D+0\n\n', '')
      .replace(/### email-signup[\s\S]*?\n\n### /, '### email-signup\nN/A — no flag.\n\n### ')
      .replace('; adds flag email-signup', ''),
  )
  const approved = await wl('plan', 'approve', NAME)
  expect(approved.code, approved.err).toBe(0)
  await deliver(f, FIRST)
  for (const slug of FIRST) expect((await wl(...keep(slug))).code).toBe(0)
  const next = JSON.parse((await wl('next', '--json')).out)
  expect(next).toMatchObject({ kind: 'learn', slug: 'email-signup' })
  expect((await wl(...keep('email-signup'))).code).toBe(0)
  expect(JSON.parse((await wl('next', '--json')).out)).toMatchObject({
    kind: 'slice',
    slug: 'send-digest',
  })
})
