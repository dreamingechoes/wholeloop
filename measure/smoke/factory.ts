// The factory smoke takes two labelled local inputs and checks that both branches stay in draft.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { JsonOutput } from '../../src/contracts/output.js'
import { SmokeStop } from './initiative.js'
import type { Fixture, Step } from './run.js'

interface FixtureIssue {
  number: number
  title: string
  body: string
  url: string
  labels: string[]
}

export const QUEUE = [
  {
    number: 31,
    title: 'Collapse repeated spaces in task titles',
    body: 'Type: fix\n\n## Acceptance criteria\n- [ ] Repeated spaces collapse — checked by test "collapses repeated spaces"\n',
    url: 'https://github.com/example/fixture/issues/31',
    labels: ['wl-autonomous'],
  },
  {
    number: 32,
    title: 'Normalize empty task titles',
    body: 'Type: fix\n\n## Acceptance criteria\n- [ ] An empty title returns Untitled — checked by test "defaults the empty title"\n',
    url: 'https://github.com/example/fixture/issues/32',
    labels: ['wl-autonomous'],
  },
  {
    number: 33,
    title: 'Write a guide',
    body: 'Type: docs',
    url: 'https://github.com/example/fixture/issues/33',
    labels: ['documentation'],
  },
] satisfies [FixtureIssue, FixtureIssue, FixtureIssue]

export async function configureFactory(
  fixture: Fixture,
  queue: readonly FixtureIssue[] = QUEUE,
  approvals = 'none',
) {
  const file = join(fixture.project, '..', 'issues.json')
  writeFileSync(file, JSON.stringify(queue))
  fixture.env.WL_SMOKE_TASKS = file
  await fixture.scripted('config', 'apply', 'github-issues')
  await fixture.scripted('config', 'set', 'approvals', approvals)
  fixture.saveSetup()
  return file
}

export async function factorySmoke(
  fixture: Fixture,
  client: string,
  model: string | undefined,
  steps: Step[],
) {
  await configureFactory(fixture)
  await fixture.scripted(
    'policy',
    'grant',
    '--until',
    'draft',
    '--points',
    'spec',
    '--runs',
    '2',
    '--tokens',
    '16000,32000',
    '--hours',
    '0.5,1',
    '--paths',
    'titles.js,titles.test.js',
  )
  const base = fixture.head()
  const shell = await fixture.command([
    'factory',
    '--client',
    client,
    ...(model ? ['--model', model] : []),
    '--json',
  ])
  const report = JSON.parse(shell.output) as JsonOutput<'wholeloop/factory@1'>
  if (!report.items || !report.factory)
    throw new SmokeStop('Factory: no queue report was returned.')
  steps.push({
    name: 'Take two labelled fixture items',
    phase:
      report.items.every(({ endpoint }) => endpoint === 'draft') && report.items.length === 2
        ? 'draft'
        : 'stopped',
    actions: [
      ...report.items.flatMap((item) => [
        `Item ${item.id}: ${item.endpoint} (${item.cost.seconds}s, ${item.cost.tokens ?? 'unknown'} output tokens).`,
        ...(item.pullRequest ? [`Pull request: ${item.pullRequest}`] : []),
        ...item.decisions.map((record) => `${record.point}: ${record.evidence}`),
        ...(item.stop ? [`${item.stop.message}\nNext: ${item.stop.next}`] : []),
      ]),
      `Total from wl factory report: ${report.total.seconds}s, ${report.total.tokens ?? 'unknown'} output tokens.`,
      ...(report.factory.notes ?? []),
      report.factory.message ?? '',
    ].filter(Boolean),
  })
  if (
    shell.code !== 0 ||
    report.items.length !== 2 ||
    report.items.some(({ endpoint, pullRequest }) => endpoint !== 'draft' || !pullRequest)
  )
    throw new SmokeStop(
      `Factory: expected two recorded draft endpoints. ${report.factory.message ?? ''}`,
    )
  const pulls = fixture.pullRequests()
  if (fixture.head() !== base || pulls.length !== 2 || pulls.some(({ isDraft }) => !isDraft))
    throw new SmokeStop(
      'Factory: the fixture must keep two drafts and leave its default branch at the starting commit.',
    )
}
