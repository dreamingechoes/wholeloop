// Work larger than one change is an initiative of ordered slices, each built as its own change (#138).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { initiativeProblems, parseSlices } from '../../src/plan/initiative.js'
import { sliceChanges } from '../../src/plan/revise-initiative.js'
import { parseSpec } from '../../src/plan/spec.js'
import { releaseNotes } from '../../src/release/notes.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun, readRunFile } from '../../src/state/store.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const NAME = 'launch-newsletter'
const SLICES = [
  '- [ ] signup-form (feat): Readers can subscribe from any post.',
  '- [ ] confirm-email (feat): New subscribers confirm their address.',
  '- [ ] weekly-digest (feat): Subscribers get a weekly digest.',
] as const

const initiative = (slices: readonly string[] = SLICES, extra = '') => `---
slug: ${NAME}
type: initiative
status: draft
---
# Launch a newsletter

${prdFields('Readers have asked for email updates.', 'Readers can receive updates by email.')}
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

async function prepareApproved(slices: readonly string[] = SLICES) {
  const project_ = project()
  await project_.wl(
    'plan',
    'start',
    NAME,
    '--type',
    'initiative',
    'Readers can follow new posts by email',
  )
  project_.write(initiative(slices))
  expect((await project_.wl('plan', 'approve', NAME)).code).toBe(0)
  return project_
}

const reuseApproved = (slices: readonly string[]) =>
  repeatFixture(
    () => prepareApproved(slices),
    ({ repo, store }) => [repo, store],
  )
const twoSlices = reuseApproved(SLICES.slice(0, 2))
const threeSlices = reuseApproved(SLICES)

async function approved(slices: readonly string[] = SLICES) {
  if (slices.length === SLICES.length && slices.every((slice, index) => slice === SLICES[index]))
    return threeSlices()
  if (slices.length === 2 && slices.every((slice, index) => slice === SLICES[index]))
    return twoSlices()
  return prepareApproved(slices)
}

describe('an initiative', () => {
  it.each(['merged', 'in progress', 'new', 'empty'])(
    'checks the slice minimum for %s',
    async (kind) => {
      const { wl, write, merged } = kind === 'new' ? project() : await approved(SLICES.slice(0, 2))
      if (kind === 'new')
        await wl('plan', 'start', NAME, '--type', 'initiative', 'Launch a newsletter')
      if (kind === 'merged' || kind === 'in progress') {
        expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Sign up')).code).toBe(0)
        if (kind === 'merged') merged('signup-form')
      }
      write(initiative(kind === 'empty' ? [] : SLICES.slice(0, 1)))
      const result = await wl('plan', 'approve', NAME)
      if (kind === 'empty' || kind === 'new') {
        expect(result.code).toBe(3)
        expect(result.err).toContain(
          kind === 'empty' ? `wl drop ${NAME}` : 'An initiative has 2 to 7',
        )
      } else expect(result.code, result.err).toBe(0)
    },
  )

  it('finishes with a merged and a dropped slice still listed', async () => {
    const { wl, merged } = await approved(SLICES.slice(0, 2))
    expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Sign up')).code).toBe(0)
    merged('signup-form')
    expect((await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')).code).toBe(0)
    expect((await wl('drop', 'confirm-email', 'Signup already confirms.')).code).toBe(0)
    const status = (await wl('status')).out.split('\n').find((line) => line.startsWith(NAME))
    expect(status?.replace(/ {2,}/g, ' ').replace(/ \(for .+\)$/, '')).toBe(
      `${NAME} done initiative, 1 of 2 slices merged, 1 dropped`,
    )
    const json = JSON.parse((await wl('status', '--json')).out)
    expect(json.runs).toContainEqual(expect.objectContaining({ slug: NAME, phase: 'done' }))
    expect(JSON.parse((await wl('next', '--json')).out).kind).toBe('idea')
    expect((await wl('learn', 'signup-form')).out).toContain(`Initiative ${NAME} is complete.`)
  })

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
        `Budget: 25.0k output tokens; check with wl plan check ${NAME}`,
        `Next: complete the PRD at that path as the initiative guide says, ask the person to approve it, then run wl plan approve ${NAME}`,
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
        '- Slice 2 must read - [ ] <slug> (<type>): <what it delivers>, or (<type>, after <slug>) or (<type>, after none), with ", measures" on the slice that delivers the success measure, such as - [ ] signup-form (feat): Readers can subscribe from any post.',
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
    const checked = await wl('plan', 'check', NAME)
    const refused = await wl('plan', 'approve', NAME)
    expect(checked.code).toBe(1)
    expect(checked.err.split('\nNext:')[0]).toBe(refused.err.split('\nNext:')[0])
    expect(checked.out).not.toContain('To approve:')
    expect(refused.err).toContain(
      'There are 1 slices. An initiative has 2 to 7: with one, plan it as a change; with more, split the initiative.',
    )
    write(initiative())
    expect((await wl('plan', 'check', NAME)).out).toContain('To approve:')
    const { code, out } = await wl('plan', 'approve', NAME)
    expect(code).toBe(0)
    expect(out).toBe(
      `Approved by the person: ${NAME}, with 3 slices. Next: plan its first slice now: wl plan start signup-form --type feat --in ${NAME} "Readers can subscribe from any post."`,
    )
    expect(findRun(store, repo, NAME)?.slices?.map((slice) => slice.slug)).toEqual([
      'signup-form',
      'confirm-email',
      'weekly-digest',
    ])
  })

  it('does not request approval for a slice with an unrecognised criterion', async () => {
    const { wl, repo, store } = await approved()
    await wl('config', 'add-check', 'test', 'node --test')
    const slug = 'signup-form'
    expect((await wl('plan', 'start', slug, '--in', NAME, 'Subscribe')).code).toBe(0)
    const file = join(repo, '.wholeloop', 'work', slug, 'spec.md')
    writeFileSync(file, SPEC.replace('checked by test', 'verified by test'))
    const checked = await wl('plan', 'check', slug)
    expect(checked.code).toBe(1)
    const refused = await wl('plan', 'approve', slug)
    expect(checked.err.split('\nNext:')[0]).toBe(refused.err.split('\nNext:')[0])
    expect(checked.err).toContain('does not end with a recognised check')
    expect(checked.out).not.toContain('To approve:')
    const state = findRun(store, repo, slug)
    expect(readRun(store, state?.id ?? '').at(-1)).not.toHaveProperty('approvalHash')
    writeFileSync(file, SPEC)
    expect((await wl('plan', 'check', slug)).out).toContain('To approve:')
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

describe('changing an approved initiative (#178)', () => {
  const [signup, confirm, weekly] = SLICES
  const exportList = '- [ ] export-list (feat): Subscribers can export their subscriptions.'
  const independentWeekly = weekly.replace('(feat)', '(feat, after none)')
  const independentSignup = signup.replace('(feat)', '(feat, after none)')
  const independentConfirm = confirm.replace('(feat)', '(feat, after none)')

  it.each(['on', 'off'])(
    'chains an initiative revision and slice approval with chain %s',
    async (chain) => {
      const { wl, write, repo } = await approved()
      expect((await wl('config', 'set', 'chain', chain)).code).toBe(0)
      expect((await wl('config', 'add-check', 'test', 'npm test')).code).toBe(0)
      write(initiative([signup, independentWeekly, confirm]))
      const revised = await wl('plan', 'approve', NAME)
      expect(revised.code, revised.err).toBe(0)
      expect(revised.out).toContain('Next: wl plan start signup-form')
      expect(revised.out.includes('in this turn')).toBe(chain === 'on')
      expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Subscribe')).code).toBe(0)
      writeFileSync(join(repo, '.wholeloop', 'work', 'signup-form', 'spec.md'), SPEC)
      const slice = await wl('plan', 'approve', 'signup-form')
      expect(slice.code, slice.err).toBe(0)
      expect(slice.out.includes('in this turn')).toBe(chain === 'on')
      expect((await wl('next')).out.includes('Follow it now.')).toBe(chain === 'on')
    },
  )

  it.each([
    [
      [signup, confirm, weekly],
      [signup, independentWeekly, exportList],
      [{ slug: 'weekly-digest', before: ['confirm-email'], after: [] }],
    ],
    [
      [signup, confirm, weekly],
      [signup, weekly],
      [{ slug: 'weekly-digest', before: ['confirm-email'], after: ['signup-form'] }],
    ],
    [[signup, confirm], [signup, confirm.replace('(feat)', '(feat, after signup-form)')], []],
  ] as const)('reports only effective dependency changes (#187)', (before, next, expected) => {
    expect(
      sliceChanges(parseSlices(before.join('\n')).slices, parseSlices(next.join('\n')).slices)
        .dependencies,
    ).toEqual(expected)
  })

  it('prints dependency changes between removed and moved slices', async () => {
    const { wl, write } = await approved([signup, confirm, weekly, exportList])
    const notices = '- [ ] send-notices (feat): Subscribers receive notices.'
    write(initiative([signup, independentWeekly, notices, confirm]))
    const result = await wl('plan', 'approve', NAME)
    expect(result.code, result.err).toBe(0)
    expect(result.out).toBe(
      [
        `Approved ${NAME} again with 4 slices.`,
        'Added slice send-notices.',
        'Removed slice export-list.',
        'weekly-digest now waits for none (was confirm-email).',
        'confirm-email now waits for send-notices (was signup-form).',
        'Moved slice weekly-digest.',
        'Moved slice confirm-email.',
        `Next: wl plan start signup-form --type feat --in ${NAME} "Readers can subscribe from any post.", in this turn.`,
      ].join('\n'),
    )
  })

  it.each([
    [
      'adding',
      [signup, confirm, weekly, exportList],
      { added: ['export-list'], removed: [], moved: [] },
    ],
    ['removing', [signup, weekly], { added: [], removed: ['confirm-email'], moved: [] }],
    [
      'moving',
      [signup, weekly, confirm],
      { added: [], removed: [], moved: ['weekly-digest', 'confirm-email'] },
    ],
    [
      'changing a dependency',
      [signup, confirm, independentWeekly],
      { added: [], removed: [], moved: [] },
    ],
  ] as const)(
    'accepts %s unstarted work and shows the changes as JSON',
    async (_label, edited, changes) => {
      const { wl, write, store, repo } = await approved()
      expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Subscribe')).code).toBe(0)
      write(initiative(edited))
      const result = await wl('plan', 'approve', NAME, '--json')
      expect(result.code, result.err).toBe(0)
      expect(JSON.parse(result.out)).toMatchObject({
        schema: 'wholeloop/plan-approve@1',
        changed: true,
        changes,
      })
      expect(JSON.parse(result.out).changes.dependencies).toEqual(
        sliceChanges(parseSlices(SLICES.join('\n')).slices, parseSlices(edited.join('\n')).slices)
          .dependencies,
      )
      expect(findRun(store, repo, 'signup-form')).toMatchObject({
        phase: 'planning',
        partOf: { slug: NAME },
      })
    },
  )

  it.each([
    [
      'removing a started slice',
      [confirm, weekly],
      false,
      'signup-form has already started; drop it with wl drop signup-form first, or keep it.',
    ],
    [
      'moving a started slice',
      [independentConfirm, independentSignup, weekly],
      false,
      'signup-form has already started; keep it in the same order as the other slices still listed.',
    ],
    [
      'a later dependency',
      [signup.replace('(feat)', '(feat, after confirm-email)'), confirm, weekly],
      false,
      'signup-form comes after confirm-email, which is not a slice listed before it.',
    ],
    [
      'an implicit dependency on dropped work',
      SLICES,
      true,
      'confirm-email waits for signup-form, which was dropped; change its after line or keep it independent with after none.',
    ],
    [
      'an explicit dependency on dropped work',
      [signup, confirm.replace('(feat)', '(feat, after signup-form)'), weekly],
      true,
      'confirm-email waits for signup-form, which was dropped; change its after line or keep it independent with after none.',
    ],
  ] as const)('refuses %s before recording anything', async (_label, edited, drop, reason) => {
    const { wl, write, store, repo } = await approved()
    expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Subscribe')).code).toBe(0)
    if (drop) expect((await wl('drop', 'signup-form', 'A form is no longer needed.')).code).toBe(0)
    const id = findRun(store, repo, NAME)?.id ?? ''
    const events = readRun(store, id)
    const saved = readRunFile(store, id, 'initiative.md')
    write(initiative(edited))
    const result = await wl('plan', 'approve', NAME)
    expect(result.code).toBe(3)
    expect(result.err).toContain(reason)
    expect(readRun(store, id)).toEqual(events)
    expect(readRunFile(store, id, 'initiative.md')).toBe(saved)
  })

  it('keeps the approved dependencies of a slice that has already started', async () => {
    const { wl, write, merged } = await approved()
    expect((await wl('plan', 'start', 'signup-form', '--in', NAME, 'Subscribe')).code).toBe(0)
    merged('signup-form')
    expect((await wl('plan', 'start', 'confirm-email', '--in', NAME, 'Confirm')).code).toBe(0)
    write(initiative([signup, independentConfirm, weekly]))
    const result = await wl('plan', 'approve', NAME)
    expect(result.code).toBe(3)
    expect(result.err).toContain(
      'confirm-email has already started; keep the slices it waits for as approved.',
    )
  })

  it('keeps other started slices and finishes once the dropped slice is removed', async () => {
    const { wl, write, merged } = await approved([signup, independentConfirm, independentWeekly])
    for (const slug of ['signup-form', 'confirm-email', 'weekly-digest'])
      expect((await wl('plan', 'start', slug, '--in', NAME, 'Newsletter')).code).toBe(0)
    expect((await wl('drop', 'confirm-email', 'Confirmation happens at signup.')).code).toBe(0)
    write(initiative([signup, independentWeekly]))
    const approval = await wl('plan', 'approve', NAME)
    expect(approval.code, approval.err).toBe(0)
    expect(approval.out).toBe(
      [
        `Approved ${NAME} again with 2 slices.`,
        'Removed slice confirm-email.',
        'Next: wl next',
      ].join('\n'),
    )
    merged('signup-form')
    merged('weekly-digest')
    const status = await wl('status')
    expect(status.out).toMatch(/launch-newsletter +done +initiative, 2 of 2 slices merged/)
    expect(status.out).toMatch(/confirm-email +dropped +Confirmation happens at signup\./)
  })

  it('quotes the slice line with a placeholder and accepts literal angle brackets in backticks', async () => {
    const { wl, write } = await approved()
    const line = '- [ ] weekly-digest (feat): Subscribers see <year> on the digest.'
    write(initiative([signup, confirm, line]))
    const result = await wl('plan', 'approve', NAME)
    expect(result.code).toBe(3)
    expect(result.err).toBe(
      [
        'The initiative cannot be approved yet:',
        '- Slices still contains a <placeholder>: "- [ ] weekly-digest (feat): Subscribers see <year> on the digest.". Text meant literally goes in backticks.',
        `Next: fix each problem in the initiative, show the person what changed, then run wl plan approve ${NAME}.`,
      ].join('\n'),
    )
    write(initiative([signup, confirm, line.replace('<year>', '`<year>`')]))
    expect((await wl('plan', 'approve', NAME)).code).toBe(0)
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
