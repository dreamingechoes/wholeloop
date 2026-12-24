// A spec with a minimum goes round its review until it is good enough, before anybody approves it:
// command by command, and in a run with nobody typing.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { approvalHash } from '../../src/plan/approval.js'
import { initiativePath, specPath } from '../../src/plan/workspace.js'
import { SPEC } from '../helpers/flow.js'
import { WHOLE } from '../helpers/scopes.js'
import { repeatFixture } from '../helpers/temp.js'
import { asked, heard, told } from '../review/angles-fixture.js'
import { fixture, idea } from '../run/headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant, only } from '../run/recovery-fixture.js'

const QUESTION = 'Should a tab count as a space?'
const FOUND = {
  ...{ level: 'serious', file: 'spec.md', line: 12 },
  note: 'The goal says every space and the criterion only looks at two.',
}
const slug = 'collapse-title-spaces'
const YES = ['confirmed', 'It says so.']
const NO = ['refuted', 'The text says it now.']
const folders = (f: Fixture) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin]
const set = (f: Fixture, key: string, value: string) =>
  f.invoke(['config', 'set', key, value, '--user'])
const finds = (found: object, ...verdictRounds: string[][]) =>
  told({ criteria: { rounds: [[found], []] }, 'criteria/refute': { verdictRounds } })

/** A plan needs 10 from two angles before its approval. */
const gated = repeatFixture(async () => {
  const f = await fixture()
  await set(f, 'plan-minimum', '10')
  await set(f, 'plan-angles', 'criteria,scope')
  await set(f, 'review-model', 'fixture/reader')
  writeFileSync(f.log, '')
  return f
}, folders)

const write = (f: Fixture, text = SPEC) => {
  writeFileSync(specPath(f.root, slug), text.replace(/^slug: .*$/m, `slug: ${slug}`))
  return f.invoke(['plan', 'check', slug])
}
const started = async (f: Fixture, text?: string) => {
  const { code, result } = await f.invoke([
    'plan',
    'start',
    slug,
    'Collapse spaces',
    '--type',
    'fix',
  ])
  expect(code, JSON.stringify(result)).toBe(0)
  return write(f, text)
}
const approve = (f: Fixture, ...more: string[]) => f.invoke(['plan', 'approve', slug, ...more])
const REVIEW = ['plan', 'review', slug]
const rounds = (f: Fixture) =>
  eventsOf(f).flatMap((event) => (event.type === 'plan.reviewed' ? [event.result] : []))
const corrections = (f: Fixture) => heard(f).filter(({ corrects }) => corrects)

it('approves only the text that its review let through', async () => {
  const f = await gated()
  const checked = await started(f)
  expect(checked, checked.err).toMatchObject({ code: 0 })
  expect(checked.result.next).toContain(`wl plan review ${slug}`)
  const early = await approve(f)
  expect(early).toMatchObject({ code: 3, result: { next: `wl plan review ${slug}` } })

  const first = await f.invoke(REVIEW, finds(FOUND, YES, NO))
  expect(first, first.err).toMatchObject({
    code: 1,
    result: { standing: 'correct', reviews: { used: 1, gate: { minimum: 10, rounds: 2 } } },
  })
  expect(first.err).toContain('round 1 of 2, minimum 10: 2 of 2 angles')
  // The reader has what was asked for beside the text, and no name of who wrote it.
  const [reader] = heard(f).filter(({ angle }) => angle === 'criteria')
  expect(reader.files[0]).toContain('Idea: Collapse spaces')
  expect(reader.files[1]).toContain('## Acceptance criteria')
  expect((await approve(f)).result.message).toContain(
    'did not reach its minimum of 10, with 1 open',
  )
  const turns = asked(f).length
  expect((await f.invoke(REVIEW, finds(FOUND, YES, NO))).code).toBe(1)
  expect(asked(f)).toHaveLength(turns)

  const corrected = SPEC.replace('repeated spaces.', 'two or more spaces in a row.')
  writeFileSync(specPath(f.root, slug), corrected.replace(/^slug: .*$/m, `slug: ${slug}`))
  const unchecked = await f.invoke(REVIEW, finds(FOUND, YES, NO))
  expect(unchecked).toMatchObject({ code: 3 })
  expect(unchecked.result.next).toContain(`wl plan check ${slug}`)
  await write(f, corrected)
  const second = await f.invoke(REVIEW, finds(FOUND, YES, NO))
  expect(second, second.err).toMatchObject({ code: 0, result: { standing: 'passed' } })
  for (const { prompt } of heard(f).filter(({ angle }) => angle))
    expect(prompt).toContain('the build writes a test with that name')
  // Nobody reads everything again, or a text would never stop having one more finding.
  for (const name of ['criteria', 'scope']) {
    const [whole, changes] = heard(f).filter(({ angle }) => angle === name)
    expect(whole.prompt).not.toContain('since.diff')
    expect(changes.prompt).toContain('since.diff has only what is different since then')
  }

  // One more line needs its review again, and the approved text is exactly the reviewed one.
  await write(f, `${corrected}\n`.replace('- Tabs.', '- Tabs.\n- Line breaks.'))
  expect((await approve(f)).result.next).toBe(`wl plan review ${slug}`)
  await write(f, corrected)
  const done = await approve(f)
  expect(done, done.err).toMatchObject({ code: 0 })
  expect(only(f).planReviews).toMatchObject({ used: 0, reviews: [{}, { passed: true }] })
})

it('puts a question that only the person can answer in the text, and takes no round for it', async () => {
  const f = await gated()
  await started(f)
  const review = await f.invoke(REVIEW, finds({ ...FOUND, asks: QUESTION }, YES, NO))
  expect(review, review.err).toMatchObject({
    code: 1,
    result: { standing: 'question', asked: [QUESTION], reviews: { used: 0 } },
  })
  const text = readFileSync(specPath(f.root, slug), 'utf8')
  expect(text).toContain(`## Open questions\n- ${QUESTION}`)
  expect(rounds(f)[0]).toMatchObject({ passed: false, asked: approvalHash(text) })
  expect((await approve(f)).code).toBe(3)
  await write(f, SPEC.replace('- Tabs.', '- Tabs, which stay as they are.'))
  const next = await f.invoke(REVIEW, finds(FOUND, YES, NO))
  expect(next, next.err).toMatchObject({ code: 0, result: { standing: 'passed' } })
  expect((await approve(f)).code).toBe(0)
})

it('stops with three choices, and lets only a person accept what is open', async () => {
  const f = await gated()
  await started(f)
  const again = finds(FOUND, YES)
  await f.invoke(REVIEW, again)
  await write(f, SPEC.replace('- Tabs.', '- Tabs and others.'))
  const stopped = await f.invoke(REVIEW, again)
  expect(stopped, stopped.err).toMatchObject({ code: 1, result: { standing: 'stopped' } })
  expect(stopped.result.next.split('\n')).toHaveLength(3)
  // A round that is spent is not won back by another text.
  await write(f, SPEC.replace('- Tabs.', '- Tabs and more.'))
  expect((await f.invoke(REVIEW, again)).result.standing).toBe('stopped')
  const step = { WHOLELOOP_HEADLESS: only(f).id, WHOLELOOP_HEADLESS_STEP: 'plan' }
  expect((await f.invoke(['plan', 'approve', slug, '--accept', 'Enough.'], step)).code).toBe(3)
  expect((await approve(f, '--accept', 'Enough.', '--by', 'policy')).code).toBe(2)
  expect((await approve(f)).code).toBe(3)
  const accepted = await approve(f, '--accept', 'Nobody types a tab here.')
  expect(accepted, accepted.err).toMatchObject({ code: 0 })
  expect(eventsOf(f).at(-1)).toMatchObject({
    ...{ type: 'plan.approved', by: 'person' },
    accepted: { note: 'Nobody types a tab here.' },
  })
})

it('gives more rounds when the person asks for them', async () => {
  const f = await gated()
  await started(f)
  await f.invoke(REVIEW, finds(FOUND, YES))
  await write(f, SPEC.replace('- Tabs.', '- Tabs and others.'))
  await f.invoke(REVIEW, finds(FOUND, YES))
  expect((await f.invoke([...REVIEW, '--rounds', '1'])).code).toBe(3)
  await write(f, SPEC.replace('- Tabs.', '- Tabs and the rest.'))
  const more = await f.invoke([...REVIEW, '--rounds', '4'], finds(FOUND, NO))
  expect(more, more.err).toMatchObject({ code: 0, result: { standing: 'passed' } })
})

it('changes nothing without a minimum, and a review there is advice', async () => {
  const f = await fixture()
  const checked = await started(f)
  expect(JSON.stringify(checked.result)).not.toContain('plan review')
  const review = await f.invoke(REVIEW, finds(FOUND, YES))
  expect(review, review.err).toMatchObject({ code: 0, result: { reviews: { reviews: [{}] } } })
  expect(review.result.standing).toBeUndefined()
  expect((await approve(f, '--accept', 'Yes.')).code).toBe(3)
  expect((await approve(f)).code).toBe(0)
})

it('reviews a PRD as advice, and leaves its approval to the person', async () => {
  const f = await gated()
  const prd = 'follow-by-email'
  const start = ['plan', 'start', prd, 'Follow the site by email', '--type', 'initiative']
  expect((await f.invoke(start)).code).toBe(0)
  writeFileSync(initiativePath(f.root, prd), WHOLE.replace(/^slug: .*$/m, `slug: ${prd}`))
  const checked = await f.invoke(['plan', 'check', prd])
  expect(checked, JSON.stringify(checked.result)).toMatchObject({ code: 0 })
  const review = await f.invoke(['plan', 'review', prd], finds(FOUND, YES))
  expect(review, review.err).toMatchObject({ code: 0, result: { reviews: { reviews: [{}] } } })
  expect(review.result.reviews).not.toHaveProperty('gate')
  expect(review.result.next).toContain('A review is advice here')
  expect(review.result.reviews.reviews[0].findings).toHaveLength(1)
  // What it found holds nothing back.
  expect((await f.invoke(['plan', 'approve', prd])).code).toBe(0)
})

it('leaves out a question that the difficulty of the plan does not need', async () => {
  const f = await gated()
  const own = join(f.store, 'angles', 'plan')
  mkdirSync(own, { recursive: true })
  const text = (when: string) =>
    `---\nname: wording\nabout: Looks at the words\nwhen: ${when}\n---\nDoes it name each message?\n`
  writeFileSync(join(own, 'wording.md'), text('src/*.js'))
  expect((await set(f, 'plan-angles', 'criteria,wording')).code).not.toBe(0)
  writeFileSync(join(own, 'wording.md'), text('normal, hard'))
  expect((await set(f, 'plan-angles', 'criteria,wording')).code).toBe(0)
  const listed = await f.text(['review', 'angles', '--plan'])
  expect(listed).toContain('wording')
  expect(listed).not.toContain('correctness')
  const easy = SPEC.replace('status: draft', 'status: draft\ndifficulty: easy').replace(
    '## Context\n',
    '## Context\nWhy easy: one line changes.\n',
  )
  await started(f, easy)
  const review = await f.invoke(REVIEW)
  expect(review, review.err).toMatchObject({ code: 0, result: { standing: 'passed' } })
  expect(rounds(f)[0]).toMatchObject({ skipped: [{ angle: 'wording' }] })
  expect(asked(f)).toEqual(['criteria'])
  expect(await f.text(REVIEW)).toContain('wording  not needed:')
})

it('says nothing about a spec until every angle answered', async () => {
  const f = await gated()
  await started(f)
  const silent = await f.invoke(REVIEW, told({ scope: { silent: 9 } }))
  expect(silent.code, silent.err).toBe(1)
  expect(silent.result.result.state).toBe('incomplete')
  expect(rounds(f)).toEqual([])
  expect((await approve(f)).result.next).toBe(`wl plan review ${slug}`)
  const before = asked(f).filter((angle) => angle === 'criteria').length
  expect((await f.invoke(REVIEW)).result.standing).toBe('passed')
  expect(asked(f).filter((angle) => angle === 'criteria')).toHaveLength(before)
})

it('corrects the spec in a run and asks the person to approve what passed', async () => {
  const f = await gated()
  await grant(f, 'planned', '--hours', '1')
  const { result, err } = await f.invoke(idea, { ...finds(FOUND, YES, NO), WL_TEST_HASTY: '1' })
  expect(result.stop, err).toMatchObject({ reason: 'person', step: 'plan' })
  expect(result.stop.message).toBe('The checked spec needs the person’s approval.')
  expect(result.planReviews.reviews).toMatchObject([
    { round: 1, passed: false },
    { round: 2, passed: true },
  ])
  const [correction] = corrections(f)
  expect(correction).toMatchObject({ corrects: 1, resumed: true })
  expect(correction.brief).toContain(FOUND.note)
  // An early approval and an early review only end the turn.
  expect(heard(f).filter(({ early }) => early !== undefined)).toMatchObject([
    { early: 1 },
    { early: 1 },
  ])
  expect(result.turns.filter(({ angle }: { angle?: string }) => angle)).not.toHaveLength(0)
  expect(await f.text(['run', result.slug])).toContain(
    'Review of the spec, a score for each round:',
  )
  const { models } = (await f.invoke(['cost', result.slug])).result
  expect(models.find(({ review }: { review?: true }) => review).turns).toBe(asked(f).length)
  const approved = await f.invoke(['run', result.slug, '--reply', APPROVE])
  expect(approved.result, approved.err).toMatchObject({ endpoint: 'planned' })
})

it('stops a run at a question for the person, and reviews the text with their answer', async () => {
  const f = await gated()
  await grant(f, 'planned', '--hours', '1')
  const found = finds({ ...FOUND, asks: QUESTION }, YES, NO)
  const { result, err } = await f.invoke(idea, found)
  expect(result.stop, err).toMatchObject({ reason: 'person', step: 'plan' })
  expect(result.stop.message).toContain(QUESTION)
  expect(result.stop.held).toBeUndefined()
  const answered = await f.invoke(['run', result.slug, '--reply', 'A tab stays a tab.'], found)
  expect(answered.result.stop, answered.err).toMatchObject({
    message: 'The checked spec needs the person’s approval.',
  })
  expect(corrections(f)[0].prompt).toContain('A tab stays a tab.')
  expect(readFileSync(specPath(f.root, result.slug), 'utf8')).toContain('A tab stays a tab.')
  expect(rounds(f)).toMatchObject([{ asked: expect.any(String) }, { passed: true }])
  const approved = await f.invoke(['run', result.slug, '--reply', APPROVE])
  expect(approved.result.endpoint).toBe('planned')
})

it('parks a run whose spec used its rounds, and words do not let it through', async () => {
  const f = await gated()
  await grant(f, 'planned', '--hours', '1')
  const again = finds(FOUND, YES)
  const { result, err } = await f.invoke(idea, again)
  expect(result.stop, err).toMatchObject({ reason: 'person', step: 'plan', held: true })
  expect(result.stop.message).toContain('Nothing was approved.')
  expect(result.stop.next).toContain('--accept')
  const said = await f.invoke(['run', result.slug, '--reply', APPROVE], again)
  expect(said).toMatchObject({ code: 3 })
  expect(said.result.message).toContain('do not let this spec through')
  const accepted = await f.invoke(['plan', 'approve', result.slug, '--accept', 'Good enough.'])
  expect(accepted, accepted.err).toMatchObject({ code: 0 })
  expect((await f.invoke(['run', result.slug])).result.endpoint).toBe('planned')
})
