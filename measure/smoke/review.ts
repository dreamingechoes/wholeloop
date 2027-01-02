// A deterministic initial draft isolates review and a real native follow-up from the plan smoke.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { JsonOutput } from '../../src/contracts/output.js'
import { modelLine } from '../../src/cost/models.js'
import { withLocationEnv } from '../../src/state/location.js'
import { specPath } from '../../src/workspace/paths.js'
import { configureFactory, modelArgs, QUEUE, type StepModels } from './factory.js'
import { SmokeStop } from './initiative.js'
import type { Fixture, Step } from './run.js'

export const REVIEW_SLUG = 'review-title-fallback'
export async function reviewSmoke(
  fixture: Fixture,
  client: string,
  model: string | undefined,
  steps: Step[],
  models?: StepModels,
) {
  console.log('Smoke: Review the seeded fixture pull request')
  await configureFactory(fixture, [QUEUE[0]])
  await fixture.scripted(
    'plan',
    'start',
    REVIEW_SLUG,
    '--type',
    'fix',
    '--issue',
    '31',
    'Normalize task titles',
  )
  writeFileSync(
    withLocationEnv(fixture.env, () => specPath(fixture.project, REVIEW_SLUG)),
    `# Normalize task titles

## Goal
Collapse repeated spaces in task titles and use Untitled for blank titles.

## Acceptance criteria
- [ ] Repeated spaces collapse — checked by test "collapses repeated spaces"

## Checks
node --test

## Open questions
`,
  )
  await fixture.scripted('plan', 'approve', REVIEW_SLUG)
  await fixture.scripted('build', 'start', REVIEW_SLUG)
  const started = fixture.status(REVIEW_SLUG)
  if (!started?.worktree) throw new SmokeStop('Review: expected a build worktree.')
  const checkout = resolve(fixture.project, started.worktree)
  writeFileSync(
    join(checkout, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
  )
  const tests = join(checkout, 'titles.test.js')
  writeFileSync(
    tests,
    `${readFileSync(tests, 'utf8')}\ntest('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))\n`,
  )
  await fixture.scripted('check', '--for', REVIEW_SLUG)
  await fixture.scripted(
    'build',
    'commit',
    REVIEW_SLUG,
    '--message',
    'fix(titles): collapse spaces',
  )
  await fixture.scripted('pr', REVIEW_SLUG, '--no-wait')
  const initial = fixture.status(REVIEW_SLUG)
  if (!initial?.pr || !initial.commit) throw new SmokeStop('Review: expected a seeded draft.')
  const base = fixture.head()
  fixture.env.WL_SMOKE_FEEDBACK = join(fixture.project, '..', 'review-feedback.json')
  writeFileSync(fixture.env.WL_SMOKE_FEEDBACK, JSON.stringify({ blankTitle: true }))
  const before = JSON.parse(
    await fixture.scripted('pr', REVIEW_SLUG, '--status', '--json'),
  ) as JsonOutput<'wholeloop/pr-status@1'>
  if (before.observation.head !== initial.commit || before.observation.ci !== 'failed')
    throw new SmokeStop('Review: expected a failing required check on the seeded head.')

  // Review from a fresh local record store, as a teammate who has no approved spec for this PR.
  const originalStore = fixture.env.WHOLELOOP_HOME
  fixture.env.WHOLELOOP_HOME = join(fixture.project, '..', 'reviewer-store')
  try {
    const { review } = JSON.parse(
      await fixture.scripted('review', 'start', String(initial.pr.number), '--json'),
    ) as JsonOutput<'wholeloop/review@1'>
    const finding =
      'Blank titles still return an empty string, as the fixture required check reports.'
    await fixture.scripted(
      'review',
      'finding',
      review.id,
      '--file',
      'titles.js',
      '--line',
      '1',
      '--note',
      finding,
    )
    const finished = JSON.parse(
      await fixture.scripted('review', 'finish', review.id, '--json'),
    ) as JsonOutput<'wholeloop/review@1'>
    if (
      review.head !== initial.commit ||
      !review.intent.includes('linked tracker') ||
      finished.review.findings.length !== 1 ||
      existsSync(`${fixture.env.WL_SMOKE_PR}.review-comments`)
    )
      throw new SmokeStop('Review: expected pinned intent and a local finding without publication.')
    steps.push({
      name: 'Review the seeded fixture pull request',
      phase: 'reviewed',
      actions: [
        `wl review start ${initial.pr.number}: ${review.head}.`,
        review.intent,
        `wl review finding ${review.id}: titles.js:1 — ${finding}`,
        `wl review finish ${review.id}: ${finished.review.findings.length} finding(s); no post.`,
        ...before.observation.checks.map(
          (check) => `${check.name}: ${check.state}${check.output ? `\n${check.output}` : ''}`,
        ),
      ],
    })
  } finally {
    fixture.env.WHOLELOOP_HOME = originalStore
  }

  console.log('Smoke: Follow up the failing fixture CI')
  await fixture.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--points',
    'result',
    '--attempts',
    '3',
    '--tokens',
    '16000,32000',
    '--hours',
    '0.5,1',
    '--paths',
    'titles.js,titles.test.js',
  )
  const result = await fixture.command([
    'run',
    REVIEW_SLUG,
    ...(await modelArgs(fixture, client, model, models)),
    '--json',
  ])
  const run = JSON.parse(result.output) as JsonOutput<'wholeloop/run@1'>
  const state = fixture.status(REVIEW_SLUG)
  const after = JSON.parse(
    await fixture.scripted('pr', REVIEW_SLUG, '--status', '--json'),
  ) as JsonOutput<'wholeloop/pr-status@1'>
  const repaired =
    result.code === 0 &&
    state?.commit &&
    state.commit !== initial.commit &&
    state.branch === initial.branch &&
    after.observation.head === state.commit &&
    after.observation.ci === 'passed' &&
    fixture.head() === base
  steps.push({
    name: 'Follow up the failing required check',
    phase: repaired ? 'repaired' : 'stopped',
    actions: [
      ...run.turns.map(
        (turn) =>
          `${turn.step}: ${turn.recorded.join(', ') || 'no recorded step'} (${turn.seconds}s, ${turn.tokens ?? 'unknown'} output tokens).`,
      ),
      ...(run.models ? [modelLine(run.models)] : []),
      ...(run.stop ? [`${run.stop.message}\nNext: ${run.stop.next}`] : []),
      `Published head ${after.observation.head}: CI ${after.observation.ci}.`,
      ...after.observation.checks.map((check) => `${check.name}: ${check.state}`),
      `Recorded total check attempts: ${state?.history.length ?? 0}.`,
    ],
  })
  if (!repaired)
    throw new SmokeStop(
      'Review: the native follow-up did not reach a new published head with passing required CI.',
    )
}
