// A rollout and a checkpoint wait for days, and the sessions that follow them do other work meanwhile.
// Only the turns that did something for them are their cost (#701).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { repoRoot } from '../../src/shared/git.js'
import type { NewEvent } from '../../src/state/events.js'
import { appendEvent, setEventSession } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { example } from '../helpers/recorded.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { agent, at, lines, person } from './session-lines.js'

const DAY = 86_400
const SLUG = 'trim-names'
type Recorded = readonly [seconds: number, event: object, run?: string]
const skill = (name: string) =>
  `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>`
/** Something that a client writes by itself. */
const note = (seconds: number) => ({
  ...person(seconds, [{ type: 'text', text: 'A note of the client' }]),
  isMeta: true,
})
const rollout = example('rollout.updated')
const checkpoint = example('learn.checkpoint')
const MERGED = { type: 'pr.merged', url: 'u', number: 1, commit: 'c', mergedAt: at(40) }

/** What a released change cost, with the entries and the events of each session. */
async function costOf(sessions: Record<string, { entries: object[]; events: Recorded[] }>) {
  const repo = tempRepo()
  const root = repoRoot(repo) ?? repo
  const [store, config] = [tempDir(), tempDir()]
  const folder = join(config, 'projects', projectFolder(root))
  mkdirSync(folder, { recursive: true })
  const all = Object.entries(sessions).flatMap(([id, { entries, events }]) => {
    writeFileSync(join(folder, `${id}.jsonl`), lines(entries))
    return events.map(([seconds, event, name = SLUG]) => ({ id, seconds, event, name }))
  })
  for (const { id, seconds, event, name } of all.sort((a, b) => a.seconds - b.seconds)) {
    const {
      at: _at,
      run: _run,
      repo: _repo,
      schema: _schema,
      ...rest
    } = event as Record<string, unknown>
    setEventSession({ client: 'claude', id })
    appendEvent(store, name, root, rest as NewEvent, new Date(at(seconds)))
  }
  setEventSession(null)
  const io = memoryIo(repo, { WHOLELOOP_HOME: store, CLAUDE_CONFIG_DIR: config })
  expect(await run(['cost', SLUG, '--json'], io), io.stderr.join('\n')).toBe(0)
  const { steps, between } = JSON.parse(io.stdout.join('\n'))
  return {
    between,
    row: (name: string) => {
      const { tokens, ...step } = steps.find(({ step }: { step: string }) => step === name)
      const { messages, toolCalls, activeSeconds } = step
      return { output: tokens.output, messages, toolCalls, activeSeconds }
    },
  }
}

/** A change until its release, with a turn of the build that records nothing. */
const RELEASED = {
  entries: [
    ...[person(0, 'Plan it'), agent(8, 'a', 100, 2)],
    ...[person(10, 'Build it'), agent(18, 'b', 200, 3)],
    ...[person(20, 'Rename that too'), agent(26, 'c', 40, 1)],
    ...[person(28, 'Commit it'), agent(34, 'd', 10, 1)],
    ...[person(38, 'Release it'), agent(41, 'e', 5, 1)],
  ],
  events: [
    [1, { type: 'plan.started', slug: SLUG }],
    [7, { type: 'plan.approved', hash: 'h' }],
    [12, { type: 'build.started', branch: 'fix/trim', base: 'main', limit: 3 }],
    [30, { type: 'build.committed', commit: 'c0ffee' }],
    [40, MERGED],
  ] as Recorded[],
}

it('counts the turns of a rollout, and not what its session did in the days between', async () => {
  const [one, two] = [DAY, 5 * DAY]
  const { row, between } = await costOf({
    first: RELEASED,
    second: {
      entries: [
        ...[person(one, 'Widen it'), agent(one + 6, 'f', 30, 1)],
        ...[person(one + 100, 'Another project'), agent(one + 9000, 'g', 900_000, 400)],
        ...[person(two - 100, 'And one more'), agent(two - 50, 'h', 70_000, 9)],
        ...[person(two, 'Widen it again'), agent(two + 4, 'i', 20, 1)],
        ...[person(two + 50, 'Thanks'), agent(two + 52, 'j', 3)],
      ],
      events: [
        [one + 5, rollout],
        [two + 3, rollout],
      ],
    },
  })
  expect(row('rollout')).toEqual({ output: 50, messages: 2, toolCalls: 2, activeSeconds: 10 })
  expect(between).toEqual({ turns: 2, outputTokens: 970_000 })
  // What has turns that record nothing is read as before, from its start to its end.
  expect(row('plan')).toEqual({ output: 100, messages: 1, toolCalls: 2, activeSeconds: 8 })
  expect(row('build')).toEqual({ output: 250, messages: 3, toolCalls: 5, activeSeconds: 20 })
  expect(row('release')).toEqual({ output: 5, messages: 1, toolCalls: 1, activeSeconds: 3 })
})

it('counts a turn that starts with the skill of the step, and records nothing yet', async () => {
  const [seven, thirty] = [7 * DAY, 30 * DAY]
  const { row, between } = await costOf({
    first: RELEASED,
    second: {
      entries: [
        ...[person(seven, skill('wl-learn')), agent(seven + 5, 'f', 60, 2)],
        ...[person(seven + 20, 'Go on'), agent(seven + 23, 'g', 7, 1)],
        ...[person(DAY * 9, 'Another project'), agent(DAY * 9 + 60, 'h', 5000, 8)],
        ...[person(thirty, skill('wl-learn')), agent(thirty + 4, 'i', 50, 2)],
        ...[person(thirty + 10, 'Keep it'), agent(thirty + 12, 'j', 6, 1)],
      ],
      events: [
        [seven + 22, checkpoint],
        [thirty + 11, example('learn.recorded')],
      ],
    },
  })
  expect(row('learn')).toEqual({ output: 123, messages: 4, toolCalls: 6, activeSeconds: 14 })
  expect(between).toEqual({ turns: 1, outputTokens: 5000 })
})

it('keeps apart two sessions that work at the same time', async () => {
  const one = DAY
  const { row, between } = await costOf({
    first: RELEASED,
    second: {
      entries: [
        ...[person(one, 'Widen it'), agent(one + 10, 'f', 30, 1), agent(one + 30, 'g', 4)],
        ...[person(one + 100, 'And now to all'), agent(one + 120, 'h', 6, 1)],
      ],
      events: [
        [one + 9, rollout],
        [one + 119, rollout],
      ],
    },
    // It followed the rollout once too, and does something else from then on.
    third: {
      entries: [
        ...[person(one + 40, 'Look at it'), agent(one + 45, 'i', 8, 1)],
        ...[person(one + 48, 'Another project'), agent(one + 105, 'j', 9000, 50)],
        ...[person(one + 110, 'Go on'), agent(one + 118, 'k', 7000, 20)],
      ],
      events: [[one + 44, rollout]],
    },
  })
  expect(row('rollout')).toEqual({ output: 48, messages: 3, toolCalls: 3, activeSeconds: 55 })
  expect(between).toEqual({ turns: 2, outputTokens: 16_000 })
})

it('leaves the turns of another change with that change', async () => {
  const [one, two] = [DAY, 3 * DAY]
  const { row, between } = await costOf({
    first: RELEASED,
    second: {
      entries: [
        ...[person(one, 'Widen it'), agent(one + 6, 'f', 30, 1)],
        ...[person(one + 20, 'Plan the next one'), agent(one + 25, 'g', 400, 2)],
        ...[person(one + 40, 'Shorter'), agent(one + 44, 'h', 300)],
        ...[person(one + 60, 'Approve it'), agent(one + 66, 'i', 50, 1)],
        ...[person(two, 'Widen it again'), agent(two + 4, 'j', 20, 1)],
      ],
      events: [
        [one + 5, rollout],
        [one + 24, { type: 'plan.started', slug: 'next-one' }, 'next-one'],
        [one + 65, { type: 'plan.approved', hash: 'h' }, 'next-one'],
        [two + 3, rollout],
      ],
    },
  })
  expect(row('rollout')).toEqual({ output: 50, messages: 2, toolCalls: 2, activeSeconds: 10 })
  expect(between).toEqual({ turns: 0, outputTokens: 0 })
})

it('ends the time of a turn with its last answer', async () => {
  const one = DAY
  const { row } = await costOf({
    first: RELEASED,
    second: {
      entries: [
        ...[person(one, 'Widen it'), note(one + 1), agent(one + 6, 'f', 30, 1), note(2 * DAY - 1)],
        ...[person(2 * DAY, 'Good morning'), agent(2 * DAY + 5, 'g', 9)],
      ],
      events: [[one + 5, rollout]],
    },
  })
  expect(row('rollout')).toMatchObject({ output: 30, activeSeconds: 6 })
})
