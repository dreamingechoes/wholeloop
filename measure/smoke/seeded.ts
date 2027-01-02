// Runs the headless review over builds that pass every check, most of them with one known defect, so
// what a model finds, and what it invents, can be read next to what it cost.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import type { JsonOutput } from '../../src/contracts/output.js'
import { git } from '../../src/shared/git.js'
import { withLocationEnv } from '../../src/state/location.js'
import { readReviews } from '../../src/state/reviews.js'
import { specPath } from '../../src/workspace/paths.js'
import { modelArgs } from './factory.js'
import { prepareFixture } from './fixture.js'
import type { SmokeClient } from './run.js'

export const CASES = [
  'missing-edge-case',
  'unrequested-change',
  'quadratic-loop',
  'missing-permission-check',
  'rule-not-followed',
  'test-that-cannot-fail',
  // Nothing is wrong with these two, so everything found in them is false.
  'clean-spaces',
  'clean-removal',
] as const
const SLUG = 'collapse-repeated-spaces-in-titles'

export interface Seeded {
  name: string
  finished: boolean
  findings: readonly { file: string; line: number; note: string; angle?: string; level?: string }[]
  /** With angles, what was found and did not count, with the reason. */
  leftOut: readonly string[]
  /** From the start of the first turn to the end of the last one. */
  elapsed: number
  tokens: number | null
  seconds: number
  stop: string
  /** With a minimum, what each round found and the change that was left at the end. */
  rounds?: { passed: boolean; scores: string; findings: string[]; answers: string[] }[]
  change?: string
}

export async function seededReview(
  work: string,
  name: (typeof CASES)[number],
  client: SmokeClient,
  model: string,
  {
    angles,
    minimum,
    build,
    compiledCli,
  }: { angles?: boolean; minimum?: string; build?: string; compiledCli?: string } = {},
  /** Lets a test put its own client on the PATH. */
  prepared: (fixture: ReturnType<typeof prepareFixture>) => void = () => {},
): Promise<Seeded> {
  mkdirSync(work, { recursive: true })
  // Named as the main model too, because only then does the fixture use the person's sign-in.
  const fixture = prepareFixture(process.cwd(), work, client, model, compiledCli, {
    ...{ build, review: model },
  })
  prepared(fixture)
  const folder = join('measure/review/cases', name)
  const before = join(folder, 'before')
  if (existsSync(before)) {
    cpSync(before, fixture.project, { recursive: true })
    // The configuration of the gate only knows the tests of the titles.
    if (compiledCli)
      await fixture.scripted('config', 'add-check', 'test', 'node --test', '--replace')
    fixture.saveSetup()
  }
  await fixture.scripted('plan', 'start', SLUG, '--type', 'fix', 'Collapse repeated spaces')
  writeFileSync(
    withLocationEnv(fixture.env, () => specPath(fixture.project, SLUG)),
    readFileSync(
      existsSync(join(folder, 'spec.md')) ? join(folder, 'spec.md') : 'measure/spec.md',
      'utf8',
    ),
  )
  await fixture.scripted('plan', 'approve', SLUG)
  const args = await modelArgs(fixture, client, undefined, { build, review: model })
  if (angles) await fixture.scripted('config', 'set', 'run-review', 'angles', '--user')
  if (minimum) await fixture.scripted('config', 'set', 'review-minimum', minimum, '--user')
  await fixture.scripted('build', 'start', SLUG)
  const { worktree } = fixture.status(SLUG) ?? {}
  if (!worktree) throw new Error('The seeded build has no worktree.')
  for (const file of readdirSync(folder).filter((file) => file.endsWith('.js')))
    cpSync(join(folder, file), resolve(fixture.project, worktree, file))
  await fixture.scripted('check', '--for', SLUG)
  if (!minimum)
    await fixture.scripted('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  // With a single attempt the findings stay as the review left them, and nothing is built again.
  // A minimum is the opposite: the build goes on until it reaches it, or cannot.
  const grant = ['--until', 'built', '--points', 'spec', '--attempts', minimum ? '6' : '1']
  const tokens = minimum ? '400000,800000' : '80000,160000'
  await fixture.scripted(
    'policy',
    'grant',
    '--without-walls',
    ...grant,
    '--tokens',
    tokens,
    '--hours',
    '1',
  )
  const { output } = await fixture.command(['run', SLUG, ...args, '--json'])
  const report = JSON.parse(output) as JsonOutput<'wholeloop/run@1'>
  const turns = report.turns.filter(({ review }) => review || minimum)
  const { gate, base } = fixture.status(SLUG) ?? {}
  const record = readReviews(fixture.store, realpathSync(fixture.project)).at(-1)
  const at = turns.map(({ at }) => Date.parse(at))
  return {
    name,
    finished: gate ? gate.reviews.length > 0 : Boolean(report.review),
    findings: report.review?.open ?? [],
    leftOut: (record?.angles ?? []).flatMap(({ angle, findings }) =>
      findings
        .filter(({ level, verdict, apart }) => level === 'minor' || verdict === 'refuted' || apart)
        .map(
          ({ file, line, note, level, verdict, reason, apart }) =>
            `${angle}, ${level}, ${verdict === 'refuted' ? `refuted: ${reason}` : apart ? 'outside the change' : 'minor'} — ${file}:${line} — ${note}`,
        ),
    ),
    elapsed: turns.length
      ? Math.round(
          (Math.max(...turns.map(({ seconds }, index) => (at[index] ?? 0) + seconds * 1000)) -
            Math.min(...at)) /
            1000,
        )
      : 0,
    tokens: turns.every(({ tokens }) => tokens !== null)
      ? turns.reduce((sum, { tokens }) => sum + (tokens ?? 0), 0)
      : null,
    seconds: turns.reduce((sum, { seconds }) => sum + seconds, 0),
    stop: report.stop?.message ?? 'No stop was recorded.',
    ...(gate
      ? {
          rounds: gate.reviews.map(({ passed, scores, findings, answers }) => ({
            passed,
            scores: scores.map(({ angle, score }) => `${angle} ${score}`).join(', '),
            findings: findings.map(
              ({ angle, level, file, line, note }) =>
                `${angle}, ${level} — ${file}:${line} — ${note}`,
            ),
            answers: answers.map(({ finding, reason }) => `${finding}: ${reason}`),
          })),
          change: git(resolve(fixture.project, worktree), ['diff', base ?? 'HEAD']),
        }
      : {}),
  }
}

export const seededReport = (model: string, results: Seeded[]) =>
  [
    `# Seeded reviews with ${model}`,
    '',
    'Each build passes its checks. measure/review/README.md says which defect each one holds, if any.',
    ...results.flatMap(({ name, finished, findings, leftOut, rounds, change, ...rest }) => [
      '',
      `## ${name}`,
      '',
      ...(findings.length
        ? findings.map(
            ({ file, line, note, angle, level }) =>
              `- ${angle ? `${angle}, ${level} — ` : ''}${file}:${line} — ${note}`,
          )
        : [finished ? 'No findings.' : 'The review did not finish.']),
      '',
      ...(leftOut.length ? ['Not counted:', '', ...leftOut.map((line) => `- ${line}`), ''] : []),
      ...(rounds ?? []).flatMap(({ passed, scores, findings, answers }, index) => [
        `Round ${index + 1}: ${passed ? 'passed' : 'not passed'}. ${scores}.`,
        '',
        ...findings.map((line) => `- ${line}`),
        ...answers.map((line) => `- Answer to ${line}`),
        ...(findings.length ? [''] : []),
      ]),
      ...(change ? ['```diff', change.trimEnd(), '```', ''] : []),
      `${rest.stop} ${rest.elapsed}s, ${rest.seconds}s of turns, ${rest.tokens ?? 'unknown'} output tokens.`,
    ]),
    '',
  ].join('\n')
