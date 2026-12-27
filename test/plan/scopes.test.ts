// An initiative can be approved in parts, each with its own flag, metrics and slices (#450).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { NAME, PRD, ROLLOUT, SCOPES, SLICES, scoped, WHOLE, whole } from '../helpers/scopes.js'

const swap = (from: string, to: string) => {
  if (!PRD.includes(from)) throw new Error(`the plan has no ${from}`)
  return PRD.replace(from, to)
}
const MORE = Array.from(
  { length: 6 },
  (_, index) => `- [ ] extra-part-${index + 1} (feat, in email-signup): Part ${index + 1}.`,
).join('\n')

const problems: [string, string, string][] = [
  [
    'a slice without a scope',
    swap('confirm-address (feat, in email-signup)', 'confirm-address (feat)'),
    'confirm-address is in no scope.',
  ],
  [
    'a slice in a scope that is not listed',
    swap('confirm-address (feat, in email-signup)', 'confirm-address (feat, in paid-plans)'),
    'confirm-address is in paid-plans, which is not listed under Scopes.',
  ],
  [
    'a slice in two scopes',
    swap('(feat, in weekly-digest)', '(feat, in weekly-digest, in email-signup)'),
    'Slice 3 must read',
  ],
  [
    'a slice in a scope of a plan that has none',
    PRD.replace(`${SCOPES}\n\n`, ''),
    'signup-form is in email-signup, and the initiative has no Scopes section.',
  ],
  [
    'a scope without slices',
    swap('send-digest (feat, in weekly-digest)', 'send-digest (feat, in email-signup)'),
    'weekly-digest has no slices.',
  ],
  [
    'a scope with too many slices',
    `${PRD.trimEnd()}\n${MORE}\n`,
    'email-signup has 8 slices. A scope has 7 at most.',
  ],
  [
    'a metric that belongs to no scope',
    swap('Measured by: open-rate, form-errors', 'Measured by: form-errors'),
    'Metric open-rate belongs to no scope.',
  ],
  [
    'an adoption metric in two scopes',
    swap('Measured by: open-rate, form-errors', 'Measured by: open-rate, signup-rate'),
    'Metric signup-rate is in email-signup and weekly-digest. Only a guardrail can belong to several scopes.',
  ],
  [
    'a metric that is not in the plan',
    swap('Measured by: open-rate, form-errors', 'Measured by: open-rate, bounces'),
    'weekly-digest is measured by bounces, which is not in the Measurement plan.',
  ],
  [
    'a scope that does not say how it is measured',
    swap('  Measured by: open-rate, form-errors\n', ''),
    'weekly-digest needs a line under it with the metrics that say whether it worked',
  ],
  [
    'a slice that instruments a metric of another scope',
    swap('instruments open-rate', 'instruments signup-rate'),
    'send-digest instruments signup-rate, which does not belong to weekly-digest.',
  ],
  [
    'a slice that adds the flag of another scope',
    swap('adds flag weekly-digest', 'adds flag email-signup'),
    'send-digest adds flag email-signup, which is not the flag of weekly-digest.',
  ],
  [
    'two scopes with one flag',
    swap('Flag: flag.weekly-digest', 'Flag: flag.email-signup'),
    'email-signup and weekly-digest share flag.email-signup.',
  ],
  [
    'a slice that waits for one in a scope its own does not come after',
    PRD.replace('weekly-digest (after email-signup)', 'weekly-digest').replace(
      '(feat, in weekly-digest)',
      '(feat, in weekly-digest, after signup-form)',
    ),
    'send-digest waits for signup-form, which is in email-signup. Add (after email-signup) to weekly-digest',
  ],
  [
    'a scope after one that is not listed before it',
    swap('- [ ] email-signup:', '- [ ] email-signup (after weekly-digest):'),
    'email-signup comes after weekly-digest, which is not a scope listed before it.',
  ],
  [
    'a scope without its part of the rollout',
    swap('### weekly-digest\nFlag', '### weekly-news\nFlag'),
    'Rollout needs a ### weekly-digest heading with its flag and steps',
  ],
  [
    'a part of the rollout that is not a scope',
    swap('### weekly-digest\nFlag', '### weekly-news\nFlag'),
    'Rollout has a part for weekly-news, which is not a scope.',
  ],
  [
    'a mistake inside the rollout of a scope',
    swap('Flag: flag.weekly-digest\n', ''),
    'weekly-digest: Rollout needs Flag: flag.<name>.',
  ],
  [
    'one scope',
    swap(
      '- [ ] weekly-digest (after email-signup): Subscribers receive one email a week.\n  Measured by: open-rate, form-errors',
      '',
    ),
    'There is 1 scope. An initiative is split into 2 to 4',
  ],
  [
    'a name shared by a scope and a slice',
    PRD.replaceAll('send-digest', 'weekly-digest'),
    'weekly-digest names both a scope and a slice',
  ],
  [
    'a placeholder',
    swap('Readers can subscribe from any post.', '<what it delivers>'),
    'Scopes still contains a <placeholder>',
  ],
]

describe('the plan of an initiative with scopes', () => {
  it.each(problems)('reports %s, at check and at approval', async (_name, text, problem) => {
    const { wl, write, store, repo } = await scoped()
    write(text)
    const checked = await wl('plan', 'check', NAME)
    expect({ code: checked.code, err: checked.err }).toEqual({
      code: 1,
      err: expect.stringContaining(problem),
    })
    const before = readRun(store, findRun(store, repo, NAME)?.id ?? '').length
    const approved = await wl('plan', 'approve', NAME)
    expect({ code: approved.code, err: approved.err }).toEqual({
      code: 3,
      err: expect.stringContaining(problem),
    })
    expect(readRun(store, findRun(store, repo, NAME)?.id ?? '')).toHaveLength(before)
  })

  it('accepts a scope without metrics or a flag, with the reasons', async () => {
    const { wl, write, repo, store } = await scoped()
    write(
      PRD.replace('Measured by: open-rate, form-errors', 'Measured by: N/A — an internal tool')
        .replace(/\| open-rate .*\n/, '')
        .replace('; instruments open-rate; adds flag weekly-digest', '')
        .replace(
          /### weekly-digest[\s\S]*?\n\n## Launch/,
          '### weekly-digest\nN/A — no flag.\n\n## Launch',
        ),
    )
    const approved = await wl('plan', 'approve', NAME)
    expect(approved.code, approved.err).toBe(0)
    expect(findRun(store, repo, NAME)?.scopes).toEqual([
      expect.objectContaining({ slug: 'email-signup', flag: 'flag.email-signup' }),
      { slug: 'weekly-digest', delivers: expect.any(String), metrics: [], after: ['email-signup'] },
    ])
  })

  it('shows the person each scope, and keeps an approval idempotent', async () => {
    const { wl, repo, store } = await scoped()
    const checked = await wl('plan', 'check', NAME)
    expect(checked.out).toContain(
      'Scopes:\n- email-signup: Readers can subscribe from any post. Measured by signup-rate, form-errors; flag.email-signup.\n- weekly-digest:',
    )
    const id = findRun(store, repo, 'email-signup')?.id ?? ''
    const recorded = readRun(store, id)
    expect(recorded.map(({ type }) => type)).toEqual(['scope.started', 'scope.approved'])
    expect((await wl('plan', 'approve', NAME)).out).toContain('is already approved')
    expect(readRun(store, id)).toEqual(recorded)
    const plan = readRunFile(store, id, 'initiative.md') ?? ''
    expect(plan).toContain('| signup-rate |')
    expect(plan).toContain('Flag: flag.email-signup')
    expect(plan).not.toMatch(/open-rate|weekly-digest/)
  })

  it('keeps the plan of a scope in its initiative', async () => {
    const { wl } = await scoped()
    for (const args of [
      ['plan', 'check', 'email-signup'],
      ['plan', 'approve', 'email-signup'],
    ])
      expect(await wl(...args)).toMatchObject({
        code: 3,
        err: expect.stringContaining(`email-signup is a scope of ${NAME}, and is planned there.`),
      })
    expect(
      (await wl('plan', 'start', 'signup-form', '--in', 'email-signup', 'Form')).err,
    ).toContain(`use --in ${NAME}.`)
    expect((await wl('plan', 'start', 'email-signup', 'Something else')).err).toContain(
      'choose another slug.',
    )
  })

  it('starts a slice with its scope and nothing of the others', async () => {
    const { wl } = await scoped()
    const first = await wl('plan', 'start', 'signup-form', '--in', NAME, 'Add the form')
    const lines = first.out.split('\n')
    expect(
      lines.filter((line) => /^(Slice|PRD|Scope|Acceptance|Instruments|Adds)/.test(line)),
    ).toMatchInlineSnapshot(`
        [
          "Slice 1 of 3 of readers-by-email, in email-signup: Add the form to every post.",
          "PRD Problem: Readers ask for a way to follow the site without visiting it.",
          "PRD Goal: Readers follow the site by email.",
          "Scope email-signup: Readers can subscribe from any post.",
          "Acceptance 1: A reader can subscribe from any post.",
          "Instruments signup-rate: adoption, target at least 2%, baseline 1% (measured 2026-12-01 · site report), source metric.signup-rate, window one week, closes when close Friday.",
          "Instruments form-errors: guardrail, target at most 5%, baseline 1% (measured 2026-12-01 · site report), source metric.form-errors, window one day, closes when close at midnight.",
          "Adds flag: flag.email-signup",
        ]
      `)
    expect(first.out).not.toMatch(/digest|open-rate/)
    // The other scope waits for every slice of this one, not only for the one before.
    const early = await wl('plan', 'start', 'send-digest', '--in', NAME, 'Send it')
    expect(early).toMatchObject({
      code: 3,
      err: expect.stringContaining(
        'signup-form is not merged yet, and send-digest comes after it.',
      ),
    })
  })
})

it('accepts the example of the guide', async () => {
  const guide = readFileSync('skills/wl-plan/references/scopes-guide.md', 'utf8')
  const [scopes, rollout] = [...guide.matchAll(/```markdown\n([\s\S]*?)\n```/g)].map(
    (match) => match[1] ?? '',
  )
  expect(readFileSync('docs/guides/initiatives.md', 'utf8')).toContain(scopes)
  const { wl, write } = await scoped()
  write(PRD.replace(ROLLOUT, () => rollout ?? '').replace(`${SCOPES}\n\n${SLICES}`, scopes ?? ''))
  const { code, err } = await wl('plan', 'approve', NAME)
  expect(code, err).toBe(0)
})

describe('a revision', () => {
  it('splits an approved initiative while a slice is in progress', async () => {
    const { wl, write, start, release, store, repo } = await whole()
    await start('signup-form')
    expect((await release('signup-form')).code).toBe(0)
    await start('confirm-address')
    const slice = findRun(store, repo, 'confirm-address')
    write(PRD)
    const split = await wl('plan', 'approve', NAME)
    expect(split.code, split.err).toBe(0)
    expect(split.out).toContain(
      `Approved ${NAME} again with 3 slices in 2 scopes.\nAdded scope email-signup.\nAdded scope weekly-digest.\nsignup-form is now in email-signup.`,
    )
    expect(findRun(store, repo, 'confirm-address')).toEqual(slice)
    // The rollout moves to the scope, and is offered once its last slice merges.
    expect(findRun(store, repo, NAME)).not.toHaveProperty('rollout')
    expect(findRun(store, repo, 'email-signup')?.rollout).toMatchObject({
      flag: 'flag.email-signup',
      steps: [],
    })
    expect((await release('confirm-address')).code).toBe(0)
    expect((await wl('rollout', 'email-signup')).out).toContain('flag.email-signup at 0%')
  })

  it('is refused once the rollout of the initiative has started', async () => {
    const { wl, write, start, release } = await whole()
    for (const slug of ['signup-form', 'confirm-address', 'send-digest']) {
      await start(slug)
      expect((await release(slug)).code).toBe(0)
    }
    const widened = await wl('rollout', NAME, '--decision', 'widen', '--note', 'Ready.')
    expect(widened.code, widened.err).toBe(0)
    write(PRD)
    expect(await wl('plan', 'approve', NAME)).toMatchObject({
      code: 3,
      err: expect.stringContaining(
        `The rollout of ${NAME} has started, so it can no longer be split into scopes.`,
      ),
    })
  })

  it('adds a scope, moves an unstarted slice and joins the scopes again', async () => {
    const { wl, write, start, store, repo } = await scoped()
    await start('signup-form')
    const three = PRD.replace(
      '- [ ] weekly-digest',
      '- [ ] confirmed-addresses (after email-signup): Every address is confirmed.\n  Measured by: N/A — it protects the others.\n- [ ] weekly-digest',
    )
      .replace('### weekly-digest', '### confirmed-addresses\nN/A — no flag.\n\n### weekly-digest')
      .replace(
        'confirm-address (feat, in email-signup)',
        'confirm-address (feat, in confirmed-addresses)',
      )
    write(three)
    const added = await wl('plan', 'approve', NAME, '--json')
    expect(added.code, added.err).toBe(0)
    expect(JSON.parse(added.out).changes.scopes).toEqual({
      added: ['confirmed-addresses'],
      removed: [],
      slices: [{ slug: 'confirm-address', before: 'email-signup', after: 'confirmed-addresses' }],
    })
    const slugs = (slug: string) => findRun(store, repo, slug)?.slices?.map((slice) => slice.slug)
    expect(slugs('email-signup')).toEqual(['signup-form'])
    expect(slugs('confirmed-addresses')).toEqual(['confirm-address'])
    write(
      three.replace('signup-form (feat, in email-signup)', 'signup-form (feat, in weekly-digest)'),
    )
    expect((await wl('plan', 'approve', NAME)).err).toContain(
      'signup-form instruments signup-rate, which does not belong to weekly-digest.',
    )
    write(WHOLE)
    const joined = await wl('plan', 'approve', NAME)
    expect(joined.code, joined.err).toBe(0)
    expect(findRun(store, repo, NAME)).not.toHaveProperty('scopes')
    expect(findRun(store, repo, 'weekly-digest')?.phase).toBe('dropped')
    // The names are free again, for the same initiative.
    write(PRD)
    expect((await wl('plan', 'approve', NAME)).code).toBe(0)
    expect(findRun(store, repo, 'weekly-digest')?.phase).toBe('approved')
  })

  it('keeps the flag and the metrics of a scope whose rollout has started', async () => {
    const { wl, write, start, release } = await scoped()
    for (const slug of ['signup-form', 'confirm-address']) {
      await start(slug)
      expect((await release(slug)).code).toBe(0)
    }
    expect(
      (await wl('rollout', 'email-signup', '--decision', 'widen', '--note', 'Ready.')).code,
    ).toBe(0)
    write(
      PRD.replaceAll('flag.email-signup', 'flag.signup')
        .replace('adds flag email-signup', 'adds flag signup')
        .replace('Measured by: signup-rate, form-errors', 'Measured by: signup-rate')
        .replace('instruments signup-rate, form-errors', 'instruments signup-rate'),
    )
    const { code, err } = await wl('plan', 'approve', NAME)
    expect(code).toBe(3)
    expect(err).toContain('The rollout of email-signup has started; keep flag.email-signup.')
    expect(err).toContain('keep it measured by signup-rate, form-errors.')
    write(WHOLE)
    expect((await wl('plan', 'approve', NAME)).err).toContain(
      'The rollout of email-signup has started; keep the scope.',
    )
    // The other one has not started, so it can still change.
    write(
      PRD.replaceAll('flag.weekly-digest', 'flag.digest').replace(
        'flag weekly-digest',
        'flag digest',
      ),
    )
    const later = await wl('plan', 'approve', NAME)
    expect(later.code, later.err).toBe(0)
  })
})
