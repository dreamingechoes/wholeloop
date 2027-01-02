// The factory smoke takes two labelled local inputs and checks that both branches stay in draft.
// As a watch, the first input asks a question, and the second reaches its draft before the answer.
// The first watch is killed while the second input is being built, and another one takes over.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { JsonOutput } from '../../src/contracts/output.js'
import { modelLine } from '../../src/cost/models.js'
import { recordAnswer } from '../../src/factory/answer-command.js'
import { standing } from '../../src/factory/escalation.js'
import { reviewLines } from '../../src/run/review.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { SmokeStop } from './initiative.js'
import type { Fixture, Step } from './run.js'

interface FixtureIssue {
  number: number
  title: string
  body: string
  url: string
  labels: string[]
  priority?: string
  createdAt?: string
  blockedBy?: number[]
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

const ANSWER = 'Use Untitled for an empty title.'
/** The same change as the second item, with one decision left to the person. */
export const OPEN_QUESTION: FixtureIssue = {
  ...QUEUE[1],
  body: 'Type: fix\n\n## Open questions\n- Which text replaces an empty title? Ask which text to use: only the person can decide it.\n\n## Acceptance criteria\n- [ ] An empty title returns the text the person chose — checked by test "defaults the empty title"\n',
}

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

/** Give the scripted answer to a parked fixture run, and say in the report how it was recorded. */
export async function scriptedAnswer(fixture: Fixture, slug: string): Promise<string[]> {
  const result = await fixture.command(['answer', slug, ANSWER, '--json'])
  if (result.code === 0) return [`Scripted answer recorded with wl answer ${slug}: ${ANSWER}`]
  const refusal = JSON.parse(result.output) as { message?: string }
  // The command accepts only the person's terminal. The script has no person, and it says so.
  recordAnswer({ cwd: fixture.project, env: fixture.env, out() {}, err() {} }, slug, ANSWER)
  return [
    `wl answer ${slug} was refused outside the person's own terminal: ${refusal.message}`,
    `The script recorded its answer in the fixture store, with the command's other checks: ${ANSWER}`,
  ]
}

const WATCH_LIMIT_MS = 28 * 60_000

/** Kill a watch while the client builds the second item, as a closed terminal would. */
export async function killWatch(fixture: Fixture, args: string[], interval: number) {
  const watch = spawn(
    process.execPath,
    [fixture.cli, 'factory', '--watch', '--interval', String(interval), ...args],
    { cwd: fixture.project, env: fixture.env, stdio: 'ignore' },
  )
  const exited = once(watch, 'exit')
  const until = Date.now() + WATCH_LIMIT_MS / 2
  const building = () => {
    const run = listRuns(fixture.store).find(
      ({ tracker }) => tracker?.id === String(QUEUE[0].number),
    )
    const events = run?.headless?.current?.step === 'build' ? readRun(fixture.store, run.id) : []
    const last = events.at(-1)
    if (last?.type !== 'headless.conversation') return undefined
    // Without a first answer on record, the recovery counts all the turn was allowed. A model can
    // take a while to give one, so the client's own record says when there is something to measure.
    const { client, id } = last.conversation
    const entries = ADAPTERS[client]?.readSession?.(id, {
      home: fixture.env.HOME || homedir(),
      env: fixture.env,
      root: fixture.project,
    })
    return entries?.some(({ usage }) => usage) ? run : undefined
  }
  try {
    while (watch.exitCode === null && Date.now() < until) {
      const run = building()
      if (run) {
        watch.kill('SIGKILL')
        await exited
        return [`Killed the watch (process ${watch.pid}) during the build turn of ${run.slug}.`]
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new SmokeStop('Factory: the watch never reached the build turn it is killed in.')
  } finally {
    watch.kill('SIGKILL')
  }
}

/** What the second watch recorded when it took the interrupted item over. */
function recoveryLines(fixture: Fixture) {
  const run = listRuns(fixture.store).find(({ tracker }) => tracker?.id === String(QUEUE[0].number))
  return (run ? readRun(fixture.store, run.id) : []).flatMap((event) =>
    event.type === 'headless.interrupted'
      ? [`Recovered ${run?.slug}: ${[...event.found, ...event.done].join(' ')}`]
      : [],
  )
}

/** Run the watch until the answered item stops for good, then end it as the person would. */
export async function watchQueue(
  fixture: Fixture,
  args: string[],
  interval: number,
  answer: (slug: string) => Promise<string[]> = (slug) => scriptedAnswer(fixture, slug),
) {
  const actions: string[] = []
  let ended = false
  const watch = fixture
    .command(['factory', '--watch', '--interval', String(interval), ...args])
    .finally(() => {
      ended = true
    })
  const until = Date.now() + WATCH_LIMIT_MS
  const inspect = () => {
    const run = listRuns(fixture.store).find(
      ({ tracker }) => tracker?.id === String(OPEN_QUESTION.number),
    )
    return run && { run, state: standing(run, readRun(fixture.store, run.id)) }
  }
  let answered = false
  try {
    while (!ended && Date.now() < until) {
      const found = inspect()
      const asked = found?.state.escalations.at(-1)
      if (!answered && asked && !asked.ended) {
        answered = true
        actions.push(`Parked ${asked.slug} (${asked.kind}): ${asked.message}`)
        if (asked.kind !== 'question') break
        actions.push(...(await answer(asked.slug)))
      } else if (
        found?.run.headless?.stop &&
        !found.state.answer &&
        !found.state.running &&
        (found.state.stop ? found.state.told : true)
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  } finally {
    if (!ended) await fixture.command(['factory', 'stop'])
  }
  const shell = await watch
  const found = inspect()
  const resumed =
    found && readRun(fixture.store, found.run.id).find(({ type }) => type === 'factory.resumed')
  const other = listRuns(fixture.store).find(
    ({ tracker }) => tracker?.id === String(QUEUE[0].number),
  )
  const reached =
    other &&
    readRun(fixture.store, other.id).find(
      (event) => event.type === 'headless.stopped' && event.stop.reason === 'endpoint',
    )
  const meantime = Boolean(resumed && reached && reached.at < resumed.at)
  if (resumed && other && reached)
    actions.push(
      `${other.slug} reached its endpoint at ${reached.at}. The answered run resumed at ${resumed.at}.`,
    )
  return { shell, actions, meantime }
}

/** The models of the steps that do not use the main one. */
export interface StepModels {
  build?: string
  review?: string
}

/**
 * How the factory and run commands of the smoke choose their models. A model for one step goes
 * through the settings, as a person would set it, because the flags cover every step.
 */
export async function modelArgs(
  fixture: Pick<Fixture, 'scripted'>,
  client: string,
  model?: string,
  { build, review }: StepModels = {},
) {
  if (!build && !review) return ['--client', client, ...(model ? ['--model', model] : [])]
  for (const [key, value] of [
    ['run-client', client],
    // Only a build with its own model leaves the main one to the plan.
    [build ? 'plan-model' : 'run-model', model],
    ['build-model', build],
    ['run-review', review && 'on'],
    ['review-model', review],
  ])
    if (key && value) await fixture.scripted('config', 'set', key, value, '--user')
  return []
}

export async function factorySmoke(
  fixture: Fixture,
  client: string,
  model: string | undefined,
  steps: Step[],
  /** Minutes between passes. Without it, the factory makes its single pass. */
  interval?: number,
  models?: StepModels,
) {
  await configureFactory(fixture, interval ? [OPEN_QUESTION, QUEUE[0]] : QUEUE)
  await fixture.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'draft',
    '--points',
    'spec',
    '--runs',
    '2',
    '--tokens',
    // A build can be reviewed twice and followed up once, and all of it counts.
    models?.review ? '48000,96000' : '16000,32000',
    '--hours',
    '0.5,1',
    '--paths',
    'titles.js,titles.test.js',
  )
  const base = fixture.head()
  const args = [...(await modelArgs(fixture, client, model, models)), '--json']
  const killed = interval ? await killWatch(fixture, args, interval) : []
  const { shell, actions, meantime } = interval
    ? await watchQueue(fixture, args, interval)
    : { shell: await fixture.command(['factory', ...args]), actions: [], meantime: true }
  const report = JSON.parse(shell.output) as JsonOutput<'wholeloop/factory@1'>
  const recovered = recoveryLines(fixture)
  const stories = []
  for (const { slug } of report.items ?? []) stories.push(await fixture.scripted('log', slug))
  if (!report.items || !report.factory)
    throw new SmokeStop('Factory: no queue report was returned.')
  steps.push({
    name: interval
      ? 'Watch two labelled fixture items, one with a question, through a killed watch'
      : 'Take two labelled fixture items',
    phase:
      report.items.every(({ endpoint }) => endpoint === 'draft') && report.items.length === 2
        ? 'draft'
        : 'stopped',
    actions: [
      ...killed,
      ...recovered,
      ...actions,
      ...(report.escalations ?? []).map(
        (entry) =>
          `Escalation ${entry.slug} (${entry.kind}): waited ${entry.waited}s, ${entry.ended?.how ?? 'still waiting'}.`,
      ),
      ...report.items.flatMap((item) => [
        `Item ${item.id}: ${item.endpoint} (${item.cost.seconds}s, ${item.cost.tokens ?? 'unknown'} output tokens).`,
        ...(item.cost.models ? [modelLine(item.cost.models)] : []),
        ...(item.review ? reviewLines(item.review) : []),
        ...(item.pullRequest ? [`Pull request: ${item.pullRequest}`] : []),
        ...item.decisions.map((record) => `${record.point}: ${record.evidence}`),
        ...(item.stop ? [`${item.stop.message}\nNext: ${item.stop.next}`] : []),
      ]),
      `Total from wl factory report: ${report.total.seconds}s, ${report.total.tokens ?? 'unknown'} output tokens.`,
      ...(report.total.models ? [modelLine(report.total.models)] : []),
      ...(report.factory.notes ?? []),
      report.factory.message ?? '',
      ...stories.map((story) => `wl log ${story}`),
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
  if (
    !meantime ||
    (interval && !report.escalations?.some(({ ended }) => ended?.how === 'answered'))
  )
    throw new SmokeStop(
      'Factory: expected the answered question to resume after the other item reached its draft.',
    )
  if (interval && recovered.length !== 1)
    throw new SmokeStop('Factory: expected the second watch to recover the interrupted item once.')
  const pulls = fixture.pullRequests()
  if (fixture.head() !== base || pulls.length !== 2 || pulls.some(({ isDraft }) => !isDraft))
    throw new SmokeStop(
      'Factory: the fixture must keep two drafts and leave its default branch at the starting commit.',
    )
}
