// Another model reads a committed headless build before anything is published. What it says can send
// the build back once, and never authorizes anything.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { APPROVE, eventsOf, finished, grant, only } from './recovery-fixture.js'
import {
  committed,
  FINDING,
  logged,
  ofReview,
  ready,
  reviews,
  stateOf,
  turns,
} from './review-fixture.js'

it('opens the draft after one clear review, in a conversation of its own', async () => {
  const { f, slug } = await ready()
  const { code, result } = await f.invoke(['run', slug])
  expect({ code, endpoint: result.endpoint }, JSON.stringify(result.stop)).toEqual({
    code: 0,
    endpoint: 'draft',
  })
  const [build, review, pull] = result.turns.slice(-3)
  expect(build).toMatchObject({ step: 'build', model: 'fixture/local' })
  expect(review).toMatchObject({ step: 'build', model: 'fixture/reader', tokens: 4 })
  expect(review.review).toMatch(/^review-/)
  expect(review.session.id).not.toBe(build.session.id)
  expect(pull).toMatchObject({ step: 'pull request' })
  expect(result.review).toEqual({ reviews: 1, open: [], answers: [] })
  // Its cost is apart from the build's, and part of what the policy counts.
  expect(result.models).toContainEqual(
    expect.objectContaining({ model: 'fixture/reader', review: true, turns: 1, tokens: 4 }),
  )
  const spent = result.turns.reduce(
    (sum: number, { tokens }: { tokens: number }) => sum + tokens,
    0,
  )
  expect((await f.invoke(['policy', 'show'])).result.usage.tokens).toBe(spent)
  const cost = await f.invoke(['cost', slug])
  expect(cost.result.models).toEqual(result.models)
  // It read the approved spec and the pinned change, and could only read and record.
  const [seen] = logged(f, '{"review"')
  expect(seen.description).toContain('## Acceptance criteria')
  expect(seen.change).toContain('+module.exports')
  const { config } = ofReview(f)[0] ?? { config: '{}' }
  const allowed = JSON.parse(config).permissions.filter(
    ({ action, effect }: Record<string, string>) =>
      effect === 'allow' && (action === 'edit' || action === 'shell'),
  )
  expect(allowed).toEqual([{ action: 'shell', resource: 'wl *', effect: 'allow' }])
})

it('sends findings back once, and the second review sees only what came after', async () => {
  const { f, slug } = await ready()
  const still = { ...FINDING, note: 'A tab is still not a space.' }
  const { result } = await f.invoke(['run', slug], reviews([FINDING], [still]))
  expect(result, JSON.stringify(result.stop)).toMatchObject({
    endpoint: 'draft',
    review: { reviews: 2, open: [still], answers: [] },
  })
  expect(
    result.turns
      .slice(-5)
      .map((turn: { review?: string; step: string }) => (turn.review ? 'review' : turn.step)),
  ).toEqual(['build', 'review', 'build', 'review', 'pull request'])
  const run = stateOf(f, slug)
  expect(run.buildCommits).toHaveLength(2)
  expect(run.history.at(-1)).toMatchObject({ passed: true })
  const [first, second] = logged(f, '{"review"')
  expect(first.description).not.toContain('Earlier findings')
  expect(second.description).toContain('titles.js:1 — A tab is not a space here.')
  expect(second.change).toContain('+module.exports')
  expect(second.change).not.toContain('titles.test.js')
  const followUp = turns(f).filter(({ step }) => step === 'build')[1]
  expect(followUp?.prompt).toContain('Another model reviewed your commit')
  // Both hear what the person decided during the run, which their own conversations never held.
  const said = `## Answers of the person during the run\n- ${APPROVE}`
  expect(first.description).toContain(said)
  const brief = join(f.root, '.wholeloop', 'work', slug, 'feedback.md')
  expect(readFileSync(brief, 'utf8')).toContain(said)
  const shown = (await f.invoke(['status'])).result
  expect(shown.runs[0].modelReviews).toMatchObject([{ followUp: 'done' }, { findings: [still] }])
})

it.each([
  ['ends its turn', {}],
  ['commits nothing', { WHOLELOOP_TEST_RUN_ANSWER_COMMITS: '1' }],
])('keeps the commit when the build answers the finding and %s', async (_name, extra) => {
  const { f, slug } = await committed()
  const { result } = await f.invoke(['run', slug], {
    ...reviews([FINDING], []),
    ...extra,
    WHOLELOOP_TEST_RUN_ANSWER: 'The spec leaves tabs out.',
  })
  expect(result, JSON.stringify(result.stop)).toMatchObject({
    endpoint: 'draft',
    review: {
      reviews: 2,
      open: [],
      answers: [{ ...FINDING, reason: 'The spec leaves tabs out.' }],
    },
  })
  expect(stateOf(f, slug).buildCommits).toHaveLength(1)
  expect(logged(f, '{"review"')[1].description).toContain('The spec leaves tabs out.')
})

it('opens the draft with the findings when the policy leaves no attempt for them', async () => {
  const { f, slug } = await committed()
  await grant(f, 'draft', '--points', 'spec', '--attempts', '1', '--hours', '0.2')
  const { result } = await f.invoke(['run', slug], reviews([FINDING]))
  expect(result).toMatchObject({ endpoint: 'draft', review: { reviews: 1, open: [FINDING] } })
})

it('does what it did before with the setting off', async () => {
  const { f, slug } = await finished('built')
  const types = eventsOf(f).map(({ type }) => type)
  expect(types).not.toContain('headless.reviewed')
  expect(only(f)).not.toHaveProperty('modelReviews')
  expect(ofReview(f)).toEqual([])
  expect((await f.invoke(['run', slug])).result).not.toHaveProperty('review')
})

it('never takes a clear review by a model for the person’s', async () => {
  const { f, slug } = await committed()
  await grant(f, 'ready', '--points', 'spec,result,ready', '--attempts', '3', '--hours', '0.2')
  const { result } = await f.invoke(['run', slug])
  expect(result).toMatchObject({
    endpoint: 'draft',
    review: { reviews: 1, open: [] },
    stop: { reason: 'person', step: 'pull request' },
  })
  const run = stateOf(f, slug)
  expect(run).not.toHaveProperty('review')
  expect(run).not.toHaveProperty('ready')
  for (const args of [
    ['pr', slug, '--ready', '--by', 'policy'],
    ['build', 'commit', slug, '--message', 'fix: x', '--by', 'policy'],
  ])
    expect((await f.invoke(args)).code, args.join(' ')).toBe(3)
  expect(git(f.root, ['rev-parse', 'main'])).toBe(run.base)
})
