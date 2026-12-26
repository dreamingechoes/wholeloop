// What happens after a release is a rollout or a checkpoint, and never another build (#502).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { eventSchema } from '../../src/contracts/events.js'
import type { StepKind } from '../../src/cost/kinds.js'
import { runSteps } from '../../src/cost/steps.js'
import { projectCosts } from '../../src/policy/policy.js'
import { repoRoot } from '../../src/shared/git.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { appendEvent, setEventSession } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { agent, at, lines, person } from './session-lines.js'

const recorded = readFileSync('test/fixtures/events/recorded.jsonl', 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line) as RunEvent)
const example = <T extends RunEvent['type']>(type: T) => {
  const found = recorded.find((event) => event.type === type)
  if (!found) throw new Error(`No recorded example of ${type}.`)
  return found as Extract<RunEvent, { type: T }>
}
const moment = (event: object, seconds: number) => ({ ...event, at: at(seconds) }) as RunEvent
const MERGED = { type: 'pr.merged', url: 'u', number: 1, commit: 'c', mergedAt: at(3) } as const
const BUILT = [
  moment({ type: 'plan.started', slug: 'trim-names' }, 1),
  moment({ type: 'build.started', branch: 'b', base: 'main', limit: 3 }, 2),
  moment(MERGED, 3),
]
const rollout = example('rollout.updated')
const kinds = (...events: object[]) =>
  runSteps(events.map((event, index) => moment(event, 10 + index))).map(({ kind }) => kind)

/**
 * The step of each event that comes in the middle of a rollout. Null is reported apart: what a
 * headless turn, a factory or a check of research spent has lines of its own.
 */
const DURING_ROLLOUT: { [T in RunEvent['type']]: StepKind | null } = {
  'discover.asked': 'discover',
  'discover.angle': 'discover',
  'discover.angle-reading': null,
  'discover.angle-asked': null,
  'discover.angle-found': null,
  'discover.angle-read': null,
  'discover.angle-looked': null,
  'discover.angle-turn': null,
  'decision.case-started': null,
  'decision.case-point': null,
  'decision.case-settled': null,
  'decision.case-ended': null,
  'step.forecast': null,
  'goal.started': null,
  'goal.checked': null,
  'goal.agreed': null,
  'goal.read': null,
  'goal.ended': null,
  'goal.continued': null,
  'goal.allowed': null,
  'goal.unmeasured': 'rollout',
  'build.answered': 'rollout',
  'build.committed': 'rollout',
  'build.kept': 'rollout',
  'build.replanned': 'rollout',
  'build.noted': 'rollout',
  'build.unreproduced': 'rollout',
  'build.reviewed': 'rollout',
  'review.accepted': 'rollout',
  'review.extended': 'rollout',
  'build.preparation-cleared': 'rollout',
  'build.preparing': 'rollout',
  'build.reopened': 'follow-up',
  'build.settings-decided': 'rollout',
  'build.settings-requested': 'rollout',
  'build.setup': 'rollout',
  'build.started': 'rollout',
  'build.updating': 'rollout',
  'check.baseline': 'rollout',
  'check.recorded': 'rollout',
  'check.unable': 'rollout',
  'reserved.written': 'rollout',
  'reserved.extended': 'rollout',
  'reserved.accepted': 'rollout',
  'criterion.confirmed': 'rollout',
  'discover.checked': 'discover',
  'discover.finished': 'discover',
  'discover.result': null,
  'discover.started': 'discover',
  'discover.verified': null,
  'discover.verifying': null,
  'errors.known': 'rollout',
  // The recorded example was read for a step.
  'errors.read': 'rollout',
  'factory.answer-refused': null,
  'factory.answered': null,
  'factory.commented': null,
  'factory.moved': null,
  'factory.seen': null,
  'factory.escalated': null,
  'factory.notified': null,
  'factory.passed': null,
  'factory.paused': null,
  'factory.unpaused': null,
  'factory.resumed': null,
  'factory.stopped': null,
  'factory.watch-ended': null,
  'factory.watch-started': null,
  'factory.worktree': null,
  'frame.decided': 'frame',
  'frame.started': 'frame',
  'headless.client': null,
  'headless.conversation': null,
  'headless.interrupted': null,
  'guide.given': null,
  'headless.moved-up': null,
  'headless.refused': null,
  'headless.replied': null,
  'headless.reviewed': null,
  'headless.started': null,
  'headless.stopped': null,
  'headless.turn': null,
  'headless.turn-started': null,
  'integration.prepared': 'rollout',
  'integration.tool-requested': 'rollout',
  'learn.board': 'rollout',
  'learn.board-shown': 'rollout',
  'learn.checked': 'learn',
  'learn.checkpoint': 'learn',
  'learn.next-task': 'learn',
  'learn.flag-removal': 'learn',
  'learn.recorded': 'learn',
  'learn.slice-completed': 'learn',
  'metric.defined': 'rollout',
  // The recorded example has no period, as wl learn reads a metric when there is no checkpoint.
  'metric.read': 'learn',
  'metric.tool-defined': 'rollout',
  'metric.tool-read': 'learn',
  'notes.retired': 'rollout',
  'plan.approved': 'plan',
  'plan.checked': 'plan',
  'plan.reviewed': 'plan',
  'plan.review-extended': 'plan',
  'plan.publication-shown': 'rollout',
  'plan.published': 'rollout',
  'plan.started': 'plan',
  'policy.integrated': 'release',
  'policy.merging': 'release',
  'policy.not-merged': 'release',
  'policy.merged': 'release',
  'policy.merge-checked': 'release',
  'policy.reverting': 'release',
  'policy.not-reverted': 'release',
  'policy.reverted': 'release',
  'policy.merge-over': 'release',
  'policy.released': 'release',
  'policy.overridden': 'rollout',
  'policy.reviewed': 'rollout',
  'task.accepted': 'rollout',
  'task.noted': 'rollout',
  'pr.body-updated': 'rollout',
  'pr.closed': 'rollout',
  'pr.followUp': 'rollout',
  'pr.merged': 'release',
  'pr.observed': 'rollout',
  'pr.opened': 'rollout',
  'pr.ready': 'rollout',
  'pr.updated': 'rollout',
  'rehearse.refused': 'rollout',
  'release.deployment-pending': 'release',
  'release.deployment-settled': 'release',
  'release.launch': 'release',
  'rollout.updated': 'rollout',
  'run.dropped': 'drop',
  'run.done': 'drop',
  'outcome.started': 'learn',
  'branch.started': 'rollout',
  'branch.checked': 'rollout',
  'outcome.updated': 'learn',
  'outcome.written': 'learn',
  'scope.approved': 'rollout',
  'scope.started': 'rollout',
  'success.before-change': 'rollout',
  'success.rehearsed': 'rollout',
}

it('gives a step to every event that can come after a release', () => {
  const types = eventSchema.anyOf.map(({ properties }) => properties.type.const)
  expect(Object.keys(DURING_ROLLOUT).sort()).toEqual([...types].sort())
  const found = types.map((type) => {
    const event = moment(example(type), 5)
    const steps = runSteps([...BUILT, moment(rollout, 4), event])
    return [type, steps.find(({ events }) => events.includes(event))?.kind ?? null]
  })
  expect(Object.fromEntries(found)).toEqual(DURING_ROLLOUT)
})

it('never names a build after the release, unless a follow-up opens it again', () => {
  const confirmed = example('criterion.confirmed')
  const learned = example('learn.recorded')
  // With no step of its own, an event opens the one that comes next.
  expect(kinds(...BUILT, confirmed, learned)).toEqual([
    'plan',
    'build',
    'release',
    'learn',
    'learn',
  ])
  expect(kinds(...BUILT, example('pr.observed'))).toEqual(['plan', 'build', 'release', 'release'])
  expect(
    kinds(...BUILT, rollout, example('build.reopened'), example('check.recorded'), MERGED, rollout),
  ).toEqual(['plan', 'build', 'release', 'rollout', 'follow-up', 'release', 'rollout'])
})

it('counts a reading in the step that asked for it', () => {
  const read = (period?: string) => ({ ...example('metric.read'), ...(period ? { period } : {}) })
  const [started, built, merged] = BUILT
  const events = [
    started,
    example('metric.defined'),
    read(),
    built,
    merged,
    rollout,
    read('rollout:observe:step-1'),
    read('rollout-person:step-1'),
    read('2026-12-08T10:00:00.000Z:D+7'),
    example('learn.checkpoint'),
  ].map((event, index) => moment(event as RunEvent, 10 + index))
  const steps = runSteps(events)
  const where = events.map((event) => steps.find((step) => step.events.includes(event))?.kind)
  expect(where).toEqual([
    ...['plan', 'plan', 'plan', 'build', 'release'],
    ...['rollout', 'rollout', 'rollout', 'learn', 'learn'],
  ])
})

it('names the rollout of an initiative, which merges nothing itself', () => {
  const initiative = { type: 'plan.started', slug: 'exports', kind: 'initiative' }
  const approved = { type: 'plan.approved', hash: 'h' }
  expect(kinds(initiative, approved, rollout, example('criterion.confirmed'), rollout)).toEqual([
    'plan',
    'rollout',
  ])
})

const SLUG = 'trim-names'
/**
 * A change with two exposure steps, a board and two checkpoints. Its last turns hold a rollout and a
 * checkpoint at once, and a turn about something else falls between two of them.
 */
function released() {
  const repo = tempRepo()
  const root = repoRoot(repo) ?? repo
  const store = tempDir()
  const config = tempDir()
  const reading = (period: string) => ({ ...example('metric.read'), period })
  const board = example('learn.board')
  const checkpoint = example('learn.checkpoint')
  const events: Record<string, [number, object][]> = {
    first: [
      [3, { type: 'plan.started', slug: SLUG }],
      [4, example('metric.defined')],
      [8, { type: 'plan.approved', hash: 'h', difficulty: { level: 'easy' } }],
      [22, { type: 'build.started', branch: 'fix/trim', base: 'main', limit: 3 }],
      [28, { type: 'build.committed', commit: 'c0ffee' }],
      [42, MERGED],
      [43, rollout],
    ],
    second: [
      [102, reading('rollout:observe:start')],
      [103, rollout],
      [122, board],
      [142, reading('rollout:observe:step-1')],
      [145, reading('a:D+7')],
      [148, checkpoint],
      [182, rollout],
      [184, board],
      [202, reading('a:D+14')],
      [203, checkpoint],
      [206, example('learn.recorded')],
      [208, example('learn.flag-removal')],
    ],
  }
  for (const [session, list] of Object.entries(events)) {
    setEventSession({ client: 'claude', id: session })
    for (const [
      seconds,
      { at: _at, run: _run, repo: _repo, schema: _schema, ...event },
    ] of list as [number, Record<string, unknown>][])
      appendEvent(store, SLUG, root, event as NewEvent, new Date(at(seconds)))
  }
  setEventSession(null)
  const folder = join(config, 'projects', projectFolder(root))
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, 'first.jsonl'),
    lines([
      ...[person(0, 'Plan it'), agent(7, 'a', 100, 2), agent(9, 'b', 10)],
      ...[person(20, 'Build it'), agent(27, 'c', 200, 3), agent(30, 'd', 20)],
      ...[person(40, 'Release it'), agent(41, 'e', 30, 1), agent(46, 'f', 5)],
    ]),
  )
  writeFileSync(
    join(folder, 'second.jsonl'),
    lines([
      ...[person(100, 'Widen it'), agent(101, 'g', 40, 1), agent(105, 'h', 4)],
      ...[person(120, 'Show the board'), agent(121, 'i', 50, 1), agent(125, 'j', 6)],
      ...[person(140, 'Check it'), agent(141, 'k', 60, 2), agent(144, 'l', 70, 1)],
      agent(150, 'm', 7),
      ...[person(160, 'Something else'), agent(162, 'n', 80)],
      ...[person(180, 'Go on'), agent(181, 'o', 90, 2), agent(186, 'p', 8)],
      ...[
        person(200, 'Decide'),
        agent(201, 'q', 11, 1),
        agent(205, 'r', 12, 1),
        agent(210, 's', 9),
      ],
    ]),
  )
  const env = { WHOLELOOP_HOME: store, CLAUDE_CONFIG_DIR: config }
  const cost = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    expect(await run(['cost', ...args], io), [...io.stdout, ...io.stderr].join('\n')).toBe(0)
    return io.stdout.join('\n')
  }
  return { root, store, env, cost, folder }
}

it('shows one row for a rollout and one for its checkpoints', async () => {
  const { cost } = released()
  const { steps } = JSON.parse(await cost(SLUG, '--json'))
  expect(
    steps.map(({ step, tokens }: { step: string; tokens: { output: number } }) => [
      step,
      tokens.output,
    ]),
  ).toEqual([
    ['plan', 110],
    ['build', 220],
    ['release', 30],
    // The end of the release turn, the two steps and both times that the board was written.
    ['rollout', 5 + 44 + 56 + 60 + 98],
    // The rest of the turn whose reading was for the first checkpoint, and the last decision.
    ['learn', 77 + 32],
  ])
  const text = await cost(SLUG)
  expect(text.match(/^(?:build|rollout|learn) /gm)).toEqual(['build ', 'rollout ', 'learn '])
})

it('says which part of a row could not be read', async () => {
  const { cost, folder } = released()
  rmSync(join(folder, 'second.jsonl'))
  const { steps, total } = JSON.parse(await cost(SLUG, '--json'))
  const row = (name: string) => steps.find(({ step }: { step: string }) => step === name)
  expect(row('rollout')).toMatchObject({ tokens: { output: 5 }, reason: expect.any(String) })
  expect(row('learn').reason).toContain('second')
  expect(total.tokens.output).toBe(110 + 220 + 30 + 5)
  const text = await cost(SLUG)
  expect(text).toMatch(/^rollout: partly unknown, the session it was recorded in, second,/m)
})

// The numbers are those that these records gave when all of it was called a build.
it('keeps the total, the allowance of a policy and the report by difficulty', async () => {
  const { root, store, env, cost } = released()
  const { total, between } = JSON.parse(await cost(SLUG, '--json'))
  expect(total).toEqual({
    seconds: 151,
    activeSeconds: 61,
    messages: 8,
    toolCalls: 15,
    tokens: { output: 732, input: 36, cacheWrite: 18_000, cacheRead: 360_000 },
  })
  expect(between).toEqual({ turns: 1, outputTokens: 80 })
  expect(projectCosts(root, store, env)).toMatchObject([{ output: 732, seconds: 205 }])
  expect(JSON.parse(await cost('--by', 'difficulty', '--json'))).toEqual({
    schema: 'wholeloop/cost-difficulty@1',
    builds: [],
    enough: 5,
    inSessions: 1,
  })
})

it('knows what a turn spent when all that it left is a refusal', () => {
  const [root, store] = [tempRepo(), tempDir()]
  const env = { HOME: tempDir(), WHOLELOOP_HOME: store }
  appendEvent(store, 'one', root, { type: 'plan.started', slug: 'one' })
  appendEvent(store, 'one', root, example('headless.started') as NewEvent)
  setEventSession({ client: 'codex', id: 'elsewhere' })
  try {
    appendEvent(store, 'one', root, example('headless.refused') as NewEvent)
  } finally {
    setEventSession(null)
  }
  const { turn } = example('headless.turn')
  const own = { step: 'plan', at: at(1), seconds: 2, tokens: 9, inputTokens: 1, recorded: [] }
  appendEvent(store, 'one', root, { type: 'headless.turn', turn: { ...turn, ...own } } as NewEvent)
  expect(projectCosts(root, store, env)).toMatchObject([{ output: 9 }])
})
