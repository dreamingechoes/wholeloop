// Runs the headless review over builds that pass every check and still hold one known defect, so
// what a model finds, and what it invents, can be read next to what it cost.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { JsonOutput } from '../../src/contracts/output.js'
import { specPath } from '../../src/plan/workspace.js'
import { withLocationEnv } from '../../src/state/location.js'
import { modelArgs } from './factory.js'
import { prepareFixture } from './fixture.js'
import type { SmokeClient } from './run.js'

export const CASES = ['missing-edge-case', 'unrequested-change', 'quadratic-loop'] as const
const SLUG = 'collapse-repeated-spaces-in-titles'

export interface Seeded {
  name: string
  finished: boolean
  findings: readonly { file: string; line: number; note: string }[]
  tokens: number | null
  seconds: number
  stop: string
}

export async function seededReview(
  work: string,
  name: (typeof CASES)[number],
  client: SmokeClient,
  model: string,
  compiledCli?: string,
  /** Lets a test put its own client on the PATH. */
  prepared: (fixture: ReturnType<typeof prepareFixture>) => void = () => {},
): Promise<Seeded> {
  mkdirSync(work, { recursive: true })
  // Named as the main model too, because only then does the fixture use the person's sign-in.
  const fixture = prepareFixture(process.cwd(), work, client, model, compiledCli, {
    review: model,
  })
  prepared(fixture)
  await fixture.scripted('plan', 'start', SLUG, '--type', 'fix', 'Collapse repeated spaces')
  writeFileSync(
    withLocationEnv(fixture.env, () => specPath(fixture.project, SLUG)),
    readFileSync('measure/spec.md', 'utf8'),
  )
  await fixture.scripted('plan', 'approve', SLUG)
  await fixture.scripted('build', 'start', SLUG)
  const { worktree } = fixture.status(SLUG) ?? {}
  if (!worktree) throw new Error('The seeded build has no worktree.')
  for (const file of ['titles.js', 'titles.test.js'])
    cpSync(join('measure/review/cases', name, file), resolve(fixture.project, worktree, file))
  await fixture.scripted('check', '--for', SLUG)
  await fixture.scripted('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  const args = await modelArgs(fixture, client, undefined, { review: model })
  // With a single attempt the findings stay as the review left them, and nothing is built again.
  const grant = ['--until', 'built', '--points', 'spec', '--attempts', '1']
  await fixture.scripted('policy', 'grant', ...grant, '--tokens', '16000,32000')
  const { output } = await fixture.command(['run', SLUG, ...args, '--json'])
  const report = JSON.parse(output) as JsonOutput<'wholeloop/run@1'>
  const turns = report.turns.filter(({ review }) => review)
  return {
    name,
    finished: Boolean(report.review),
    findings: report.review?.open ?? [],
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
    'Each build passes its checks and holds one known defect, which measure/review/README.md describes.',
    ...results.flatMap(({ name, finished, findings, tokens, seconds, stop }) => [
      '',
      `## ${name}`,
      '',
      ...(findings.length
        ? findings.map(({ file, line, note }) => `- ${file}:${line} — ${note}`)
        : [finished ? 'No findings.' : 'The review did not finish.']),
      '',
      `${stop} ${seconds}s, ${tokens ?? 'unknown'} output tokens.`,
    ]),
    '',
  ].join('\n')
