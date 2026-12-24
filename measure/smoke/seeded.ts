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
import { specPath } from '../../src/plan/workspace.js'
import { withLocationEnv } from '../../src/state/location.js'
import { readReviews } from '../../src/state/reviews.js'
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
}

export async function seededReview(
  work: string,
  name: (typeof CASES)[number],
  client: SmokeClient,
  model: string,
  { angles, compiledCli }: { angles?: boolean; compiledCli?: string } = {},
  /** Lets a test put its own client on the PATH. */
  prepared: (fixture: ReturnType<typeof prepareFixture>) => void = () => {},
): Promise<Seeded> {
  mkdirSync(work, { recursive: true })
  // Named as the main model too, because only then does the fixture use the person's sign-in.
  const fixture = prepareFixture(process.cwd(), work, client, model, compiledCli, {
    review: model,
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
  await fixture.scripted('build', 'start', SLUG)
  const { worktree } = fixture.status(SLUG) ?? {}
  if (!worktree) throw new Error('The seeded build has no worktree.')
  for (const file of readdirSync(folder).filter((file) => file.endsWith('.js')))
    cpSync(join(folder, file), resolve(fixture.project, worktree, file))
  await fixture.scripted('check', '--for', SLUG)
  await fixture.scripted('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  const args = await modelArgs(fixture, client, undefined, { review: model })
  if (angles) await fixture.scripted('config', 'set', 'run-review', 'angles', '--user')
  // With a single attempt the findings stay as the review left them, and nothing is built again.
  const grant = ['--until', 'built', '--points', 'spec', '--attempts', '1']
  await fixture.scripted('policy', 'grant', ...grant, '--tokens', '80000,160000')
  const { output } = await fixture.command(['run', SLUG, ...args, '--json'])
  const report = JSON.parse(output) as JsonOutput<'wholeloop/run@1'>
  const turns = report.turns.filter(({ review }) => review)
  const record = readReviews(fixture.store, realpathSync(fixture.project)).at(-1)
  const at = turns.map(({ at }) => Date.parse(at))
  return {
    name,
    finished: Boolean(report.review),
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
  }
}

export const seededReport = (model: string, results: Seeded[]) =>
  [
    `# Seeded reviews with ${model}`,
    '',
    'Each build passes its checks. measure/review/README.md says which defect each one holds, if any.',
    ...results.flatMap(({ name, finished, findings, leftOut, tokens, seconds, elapsed, stop }) => [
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
      `${stop} ${elapsed}s, ${seconds}s of turns, ${tokens ?? 'unknown'} output tokens.`,
    ]),
    '',
  ].join('\n')
