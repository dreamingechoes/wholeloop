// Work larger than one change is an initiative of ordered slices, each built as its own change (#138).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { initiativeProblems, parseSlices } from '../../src/plan/initiative.js'
import { parseSpec } from '../../src/plan/spec.js'
import { releaseNotes } from '../../src/release/notes.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const NAME = 'launch-newsletter'
const SLICES = [
  '- [ ] signup-form (feat): Readers can subscribe from any post.',
  '- [ ] confirm-email (feat): New subscribers confirm their address.',
  '- [ ] weekly-digest (feat): Subscribers get a weekly digest.',
]

const initiative = (slices: string[] = SLICES, extra = '') => `---
slug: ${NAME}
type: initiative
status: draft
---
# Launch a newsletter

## Goal
Readers can follow new posts by email.

## Context
Readers have asked for email updates.

## Slices
${slices.join('\n')}

## Out of scope
- Paid subscriptions.

## Open questions
${extra}`

function project() {
  const store = tempDir()
  const repo = tempRepo()
  const io = () =>
    memoryIo(repo, { PATH: process.env.PATH, HOME: process.env.HOME, WHOLELOOP_HOME: store })
  const wl = async (...args: string[]) => {
    const out = io()
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  const write = (text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', NAME, 'initiative.md'), text)
  /** Records a slice as merged, as wl release would after its pull request. */
  const merged = (slug: string) => {
    const state = findRun(store, repo, slug)
    if (!state) throw new Error(`no run ${slug}`)
    appendEvent(store, state.id, repo, {
      type: 'pr.merged',
      url: 'https://example.com/pull/1',
      number: 1,
      commit: 'abcdef1234567890',
      mergedAt: '2026-12-08T10:00:00Z',
    })
  }
  return { store, repo, wl, write, merged }
}

async function approved() {
  const project_ = project()
  await project_.wl(
    'plan',
    'start',
    NAME,
    '--type',
    'initiative',
    'Readers can follow new posts by email',
  )
  project_.write(initiative())
  expect((await project_.wl('plan', 'approve', NAME)).code).toBe(0)
  return project_
}

describe('an initiative', () => {
  it('starts with no branch and no checks', async () => {
    const { wl } = project()
    const { code, out } = await wl(
      'plan',
      'start',
      NAME,
      '--type',
      'initiative',
      'Readers can follow new posts by email',
    )
    expect(code).toBe(0)
    expect(out).toBe(
      [
        `Initiative: .wholeloop/work/${NAME}/initiative.md`,
        'Approvals: spec-and-result',
        `Next: write the initiative at that path as the initiative guide says, ask the person to approve it, then run wl plan approve ${NAME}`,
      ].join('\n'),
    )
  })

  it('is refused with every problem listed', async () => {
    const { wl, write } = project()
    await wl('plan', 'start', NAME, '--type', 'initiative', 'Readers can follow new posts by email')
    await wl('plan', 'start', 'weekly-digest', 'Send a digest')
    write(
      initiative(
        [SLICES[0] ?? '', '- [ ] Confirm email', SLICES[2] ?? '', SLICES[0] ?? ''],
        'Which provider?',
      ),
    )
    const { code, err } = await wl('plan', 'approve', NAME)
    expect(code).toBe(3)
    expect(err).toContain(
      [
        'The initiative cannot be approved yet:',
        '- Slice 2 must read - [ ] <slug> (<type>): <what it delivers>, or (<type>, after <slug>) or (<type>, after none), such as - [ ] signup-form (feat): Readers can subscribe from any post.',
        '- The slug weekly-digest is already used by other work here; choose another.',
        '- The slug signup-form is listed twice.',
        '- Open questions must be resolved and emptied before approval.',
      ].join('\n'),
    )
  })

  it('is refused with one slice, and approved with its slices in order', async () => {
    const { wl, write, store, repo } = project()
    await wl('plan', 'start', NAME, '--type', 'initiative', 'Readers can follow new posts by email')
    write(initiative([SLICES[0] ?? '']))
    expect((await wl('plan', 'approve', NAME)).err).toContain(
      'There are 1 slices. An initiative has 2 to 7: with one, plan it as a change; with more, split the initiative.',
    )
    write(initiative())
    const { code, out } = await wl('plan', 'approve', NAME)
    expect(code).toBe(0)
    expect(out).toBe(
      `Approved ${NAME} with 3 slices. Next: plan its first slice now: wl plan start signup-form --type feat --in ${NAME} "Readers can subscribe from any post."`,
    )
    expect(findRun(store, repo, NAME)?.slices?.map((slice) => slice.slug)).toEqual([
      'signup-form',
      'confirm-email',
      'weekly-digest',
    ])
  })

  it('is never built itself', async () => {
    const { wl } = await approved()
    const { code, err } = await wl('build', 'start', NAME)
    expect(code).toBe(3)
    expect(err).toContain(
      `${NAME} is an initiative, so its slices are built, not the initiative itself.`,
    )
  })
})

describe('a slice', () => {
  it('starts only from an approved initiative that lists it', async () => {
    const { wl, write } = project()
    await wl('plan', 'start', NAME, '--type', 'initiative', 'Readers can follow new posts by email')
    write(initiative())
    expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Signup')).err).toContain(
      `${NAME} is not approved yet.`,
    )
    await wl('plan', 'approve', NAME)
    const missing = await wl('plan', 'start', 'export-feed', '--in', NAME, 'Feed')
    expect(missing.code).toBe(3)
    expect(missing.err).toContain(
      `export-feed is not a slice of ${NAME}. Its slices are signup-form, confirm-email, weekly-digest.`,
    )
    const unknown = await wl('plan', 'start', 'signup-form', '--in', 'no-such-plan', 'Signup')
    expect(unknown.err).toContain('No initiative named no-such-plan here.')
  })

  it('waits for the slice before it to be merged, then names its place', async () => {
    const { wl, merged } = await approved()
    const early = await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')
    expect(early.code).toBe(3)
    expect(early.err).toContain('signup-form is not merged yet, and confirm-email comes after it.')
    const first = await wl(
      'plan',
      'start',
      'signup-form',
      '--in',
      NAME,
      'Readers can subscribe from any post.',
    )
    expect(first.code).toBe(0)
    expect(first.out).toContain(
      `Slice 1 of 3 of ${NAME}: Readers can subscribe from any post.\nBranch: feat/signup-form`,
    )
    expect((await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')).code).toBe(3)
    merged('signup-form')
    const second = await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')
    expect(second.code).toBe(0)
    expect(second.out).toContain(`Slice 2 of 3 of ${NAME}: New subscribers confirm their address.`)
  })

  it('keeps the type the initiative gave it', async () => {
    const { wl } = await approved()
    const { code, err } = await wl(
      'plan',
      'start',
      'signup-form',
      '--type',
      'fix',
      '--in',
      NAME,
      'Signup',
    )
    expect(code).toBe(2)
    expect(err).toContain(`${NAME} lists signup-form as feat: drop --type or use --type feat.`)
  })

  it('shows in wl status with its initiative and place', async () => {
    const { wl, merged } = await approved()
    await wl('plan', 'start', 'signup-form', '--in', NAME, 'Signup')
    merged('signup-form')
    await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')
    const { out } = await wl('status')
    expect(out).toContain('initiative, 1 of 3 slices merged; next confirm-email (planning)')
    expect(out).toContain(`spec in progress (slice 2 of 3 of ${NAME})`)
    expect(out).toContain(`merged as abcdef1 on 2026-12-08 (slice 1 of 3 of ${NAME})`)
  })
})

describe('release notes of a slice', () => {
  it('name the initiative and the slice', () => {
    const notes = releaseNotes({
      title: 'feat(newsletter): let readers subscribe from any post',
      spec: parseSpec(SPEC),
      url: 'https://github.com/example/fixture/pull/9',
      merge: { commit: '1234567890abcdef', at: '2026-12-08T09:30:00Z' },
      followUps: [],
      run: { why: 'Readers asked for email updates.', issue: null, lastCheck: null } as never,
      slice: {
        initiative: NAME,
        position: 1,
        of: 3,
        delivers: 'Readers can subscribe from any post.',
      },
    })
    expect(notes.split('\n').slice(0, 5)).toEqual([
      '# feat(newsletter): let readers subscribe from any post',
      '',
      `Slice 1 of 3 of ${NAME}: Readers can subscribe from any post.`,
      '',
      'Readers asked for email updates.',
    ])
  })
})

describe('slice lines', () => {
  it.each([
    ['a slice', '- [ ] signup-form (feat): Subscribe.', 1, 0],
    ['a ticked slice', '- [x] signup-form (feat): Subscribe.', 1, 0],
    ['a bad type', '- [ ] signup-form (feature): Subscribe.', 0, 1],
    ['a bad slug', '- [ ] Signup (feat): Subscribe.', 0, 1],
    ['no delivery', '- [ ] signup-form (feat):', 0, 1],
  ])('reads %s', (_, line, slices, problems) => {
    const parsed = parseSlices(line)
    expect([parsed.slices.length, parsed.problems.length]).toEqual([slices, problems])
  })

  it.each([
    ['no after', '- [ ] weekly-digest (feat): Digest.', undefined],
    ['after none', '- [ ] weekly-digest (feat, after none): Digest.', []],
    ['after one slice', '- [ ] weekly-digest (feat, after signup-form): Digest.', ['signup-form']],
    [
      'after two',
      '- [ ] weekly-digest (feat, after signup-form, confirm-email): Digest.',
      ['signup-form', 'confirm-email'],
    ],
    ['a word that is not after', '- [ ] weekly-digest (feat, before signup-form): Digest.', null],
    ['after with nothing', '- [ ] weekly-digest (feat, after): Digest.', null],
  ])('reads the slices it needs with %s (#159)', (_, line, after) => {
    const parsed = parseSlices(line)
    if (after === null) expect(parsed.problems).toHaveLength(1)
    else expect(parsed.slices[0]?.after).toEqual(after)
  })

  it('refuses after a slice that is not listed before it (#159)', () => {
    const spec = parseSpec(
      initiative([
        '- [ ] signup-form (feat, after weekly-digest): Subscribe.',
        '- [ ] weekly-digest (feat): Digest.',
        '- [ ] confirm-email (feat, after nothing-here): Confirm.',
      ]),
    )
    expect(initiativeProblems(spec, new Set()).problems).toEqual([
      'signup-form comes after weekly-digest, which is not a slice listed before it.',
      'confirm-email comes after nothing-here, which is not a slice listed before it.',
    ])
  })
})

describe('independent slices (#159)', () => {
  const PARALLEL = [
    SLICES[0] ?? '',
    '- [ ] confirm-email (feat, after none): New subscribers confirm their address.',
    SLICES[2] ?? '',
  ]

  it('start while the slice before them is still in progress', async () => {
    const { wl, write } = project()
    await wl('plan', 'start', NAME, '--type', 'initiative', 'Readers can follow new posts by email')
    write(initiative(PARALLEL))
    expect((await wl('plan', 'approve', NAME)).code).toBe(0)
    const next = await wl('next')
    expect(next.out).toBe(
      [
        `Slice 1 of 3 of ${NAME} is next: Readers can subscribe from any post.`,
        `  /wl-plan --in ${NAME} signup-form (feat): Readers can subscribe from any post.`,
        `Slice 2 of 3 of ${NAME} is next: New subscribers confirm their address.`,
        `  /wl-plan --in ${NAME} confirm-email (feat): New subscribers confirm their address.`,
        'Each can run in its own session.',
        'Follow it now.',
      ].join('\n'),
    )
    expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Subscribe')).code).toBe(0)
    expect((await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')).code).toBe(0)
    // Without after, the third still waits for the one before it.
    const third = await wl('plan', 'start', 'weekly-digest', '--in', NAME, 'Digest')
    expect(third.code).toBe(3)
    expect(third.err).toContain(
      'confirm-email is not merged yet, and weekly-digest comes after it.',
    )
    const status = await wl('status')
    expect(status.out).toContain(
      `initiative, 0 of 3 slices merged; next signup-form (planning), confirm-email (planning)`,
    )
  })
})
