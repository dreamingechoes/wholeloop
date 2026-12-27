// A person's decision is recorded only after the client's records show the person spoke since
// they were asked, or with heard unknown when the records cannot be read (#274, #275).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseLine, projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { personSpoke, requireHeard, UNHEARD_LINE } from '../../src/person/heard.js'
import { startingRollout } from '../../src/rollout/state.js'
import { repoRoot } from '../../src/shared/git.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, repeatCommittedBuild, SLUG } from '../helpers/flow.js'
import { repeatFixture, tempDir } from '../helpers/temp.js'

const freshBuild = repeatCommittedBuild()

const SESSION = 'feed0005-session'
const MERGED = JSON.stringify({
  state: 'MERGED',
  title: 'fix(titles): collapse repeated spaces',
  url: 'https://github.com/example/fixture/pull/7',
  mergedAt: '2026-12-01T09:30:00Z',
  mergeCommit: { oid: 'abcdef1234567890' },
})
const PROBLEM = `---
slug: ${SLUG}
type: problem
---
# Titles carry repeated spaces

## Problem
Exported titles carry repeated spaces, and readers report them as broken.

## Owner
The exports team decides; readers feel it.

## Evidence
- Two of the last ten reader reports are about spacing. Source: the support inbox.

## Unknowns
How many titles are affected.

## Success measure
No spacing report in the month after release.
`

const later = () => new Date(Date.now() + 1000).toISOString()
const asked = { type: 'user', message: { role: 'user', content: 'Plan it.' } }

it.each(['rollout', 'checkpoint', 'metric'] as const)(
  'moves the boundary only on a changed %s read',
  (kind) => {
    const repo = tempDir()
    const home = tempDir()
    const dir = join(home, 'projects', projectFolder(repo))
    mkdirSync(dir, { recursive: true })
    const stamp = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()
    writeFileSync(
      join(dir, `${SESSION}.jsonl`),
      `${JSON.stringify({ ...asked, timestamp: stamp(2) })}\n`,
    )
    const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: SESSION }
    const read = (value: number, second: number): RunEvent => {
      const row = {
        metric: 'errors',
        kind: 'guardrail' as const,
        baseline: null,
        value,
        state: 'value' as const,
        change: null,
        target: 'at most 5',
        met: true,
        evidence: 'observed' as const,
        channel: 'command' as const,
      }
      const event: NewEvent =
        kind === 'rollout'
          ? {
              type: 'rollout.updated',
              rollout: {
                ...startingRollout('flag.checkout'),
                exposure: { percent: value, channel: 'command', evidence: 'observed' },
              },
            }
          : kind === 'checkpoint'
            ? {
                type: 'learn.checkpoint',
                checkpoint: {
                  day: 0,
                  due: stamp(0),
                  anchor: stamp(0),
                  window: { start: stamp(0), end: stamp(0) },
                  recordedAt: stamp(second),
                  impact: [row],
                  success: [],
                  decision: null,
                  note: null,
                },
              }
            : {
                type: 'learn.checked',
                observation: [{ name: 'metric errors', value: String(value) }],
              }
      return { schema: 'wholeloop/event@1', repo, run: 'change', at: stamp(second), ...event }
    }
    const point = kind === 'rollout' ? 'rollout.updated' : 'learn.recorded'
    expect(personSpoke([read(0, 1), read(0, 3)], repo, { env }, point)).toBe('yes')
    expect(personSpoke([read(0, 1), read(1, 3)], repo, { env }, point)).toBe('no')
    expect(() => requireHeard([read(0, 1), read(1, 3)], repo, { env }, point)).toThrow(
      kind === 'rollout' ? 'exposure read 1% instead of 0%' : 'metric errors read 1',
    )
  },
)

const freshRelease = repeatFixture(
  async () => {
    const context = await committedBuild()
    expect(await run(['pr', SLUG], context.io())).toBe(0)
    expect(await run(['release', SLUG], context.io({ FAKE_GH_VIEW: MERGED }))).toBe(0)
    return context
  },
  ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
)

/** What the person's turn looks like in the client's records, or none at all. */
const TURNS = {
  'a written message': [{ ...asked, message: { role: 'user', content: 'Keep it.' } }],
  'an answer through the question tool': [
    {
      type: 'user',
      toolUseResult: { questions: [], answers: { 'Keep it?': 'Keep' } },
      message: { role: 'user', content: [{ type: 'tool_result', content: 'answered' }] },
    },
  ],
  'a cancelled question': [
    {
      type: 'user',
      toolUseResult: 'The user rejected the question.',
      message: { role: 'user', content: [{ type: 'tool_result', content: 'cancelled' }] },
    },
  ],
  nothing: [],
} as const

/** A run at each decision, in a repository whose client records live in a temporary folder. */
async function at(step: 'approve' | 'decide' | 'learn') {
  const context = await (step === 'learn' ? freshRelease() : freshBuild())
  const config = tempDir()
  const folder = join(config, 'projects', projectFolder(repoRoot(context.repo) ?? context.repo))
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `${SESSION}.jsonl`)
  writeFileSync(file, `${JSON.stringify({ ...asked, timestamp: new Date(0).toISOString() })}\n`)
  const session = { CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_SESSION_ID: SESSION }
  let args: string[]
  let slug = SLUG
  if (step === 'learn') {
    args = [
      'learn',
      SLUG,
      '--decision',
      'keep',
      '--note',
      'Readers stopped reporting it.',
      '--no-wait',
    ]
  } else if (step === 'decide') {
    slug = 'spaced-titles'
    await run(['frame', 'start', slug, 'Titles carry repeated spaces'], context.io())
    writeFileSync(
      join(context.repo, '.wholeloop', 'work', slug, 'problem.md'),
      PROBLEM.replace(SLUG, slug),
    )
    args = ['frame', 'decide', slug, 'go', '--note', 'Readers report it.']
  } else {
    slug = 'trim-titles'
    await run(['plan', 'start', slug, 'Trim titles'], context.io())
    writeFileSync(
      join(context.repo, '.wholeloop', 'work', slug, 'spec.md'),
      `---\nslug: ${slug}\ntype: fix\n---\n# Trim titles\n\n## Goal\nTitles have no outer spaces.\n\n## Acceptance criteria\n- [ ] Outer spaces go — checked by command "node --test"\n\n## Checks\n- npm test\n`,
    )
    args = ['plan', 'approve', slug]
  }
  const speak = (turns: readonly object[], timestamp = later()) => {
    for (const turn of turns) appendFileSync(file, `${JSON.stringify({ ...turn, timestamp })}\n`)
  }
  const act = async (env: NodeJS.ProcessEnv = session, extra: string[] = []) => {
    const out = context.io(env)
    const code = await run([...args, ...extra], out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  const last = () =>
    readRun(context.store, findRun(context.store, context.repo, slug)?.id ?? '').at(-1)
  const state = () => findRun(context.store, context.repo, slug)
  return { ...context, speak, act, last, state, session, slug }
}

const TYPES = { approve: 'plan.approved', decide: 'frame.decided', learn: 'learn.recorded' }

describe.each(['approve', 'decide', 'learn'] as const)('wl at %s', (step) => {
  it.each([
    ['a written message', 0, 'yes'],
    ['an answer through the question tool', 0, 'yes'],
    ['a cancelled question', 3, null],
    ['nothing', 3, null],
  ] as const)('after %s, exits %i', async (turn, code, heard) => {
    const p = await at(step)
    const before = p.last()
    p.speak(TURNS[turn])
    const result = await p.act()
    expect(result.code, result.err).toBe(code)
    if (heard) expect(p.last()).toMatchObject({ type: TYPES[step], heard })
    else {
      expect(result.err).toContain('The person has not answered since they were asked')
      expect(result.err).toContain('Next: ask the person for the decision in your reply')
      expect(p.last()).toEqual(before)
    }
  })

  it('records heard unknown, and says so, when the records cannot be read', async () => {
    const p = await at(step)
    const result = await p.act({ ...p.session, CLAUDE_CODE_SESSION_ID: 'no-such-session' })
    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain(UNHEARD_LINE)
    expect(p.last()).toMatchObject({ type: TYPES[step], heard: 'unknown' })
    const out = p.io()
    expect(await run(['status'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('decided without a check that the person spoke')
    expect(p.state()?.unheard).toBe(true)
  })

  it('records a decision taken outside any client session', async () => {
    const p = await at(step)
    const result = await p.act({})
    expect(result.code, result.err).toBe(0)
    expect(result.out).not.toContain(UNHEARD_LINE)
    expect(p.last()).toMatchObject({ type: TYPES[step], heard: 'no session' })
  })
})

it('binds a first approval and a revised approval to the last document shown', async () => {
  const p = await at('approve')
  const file = specPath(p.repo, p.slug)
  const original = readFileSync(file, 'utf8')
  const check = () => run(['plan', 'check', p.slug], p.io(p.session))
  expect(await check()).toBe(0)
  expect(p.last()).toMatchObject({
    type: 'plan.checked',
    approvalHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  p.speak(TURNS['a written message'])
  writeFileSync(file, original.replace('type: fix', 'type: feat'))
  expect(await p.act()).toMatchObject({
    code: 3,
    err: expect.stringContaining(`run wl plan check ${p.slug}`),
  })
  expect(await check()).toBe(0)
  p.speak(TURNS['a written message'])
  expect((await p.act()).code).toBe(0)
  writeFileSync(
    file,
    `${readFileSync(file, 'utf8')}\n## Context\nThe feed uses these titles too.\n`,
  )
  expect(await check()).toBe(0)
  p.speak(TURNS['a written message'])
  appendFileSync(file, 'The sidebar also uses them.\n')
  expect(await p.act()).toMatchObject({
    code: 3,
    err: expect.stringContaining('changed since it was shown'),
  })
  expect(await check()).toBe(0)
  p.speak(TURNS['a written message'])
  expect((await p.act()).code).toBe(0)
  expect(p.last()).toMatchObject({ type: 'plan.approved', heard: 'yes' })
})

it('accepts a reply for every decision until the session asks again', async () => {
  const p = await at('approve')
  const start = p.last()
  if (!start) throw new Error('Expected the recorded plan.')
  const tick = (offset: number) => new Date(Date.parse(start.at) + offset).toISOString()
  const approval = {
    ...start,
    type: 'plan.approved',
    hash: 'shown',
    at: tick(200),
    replyAt: tick(100),
    session: { client: 'claude', id: SESSION },
  } as const
  const events = [start, approval]
  p.speak([{ ...asked, message: { content: 'Approve the plan and widen the flag.' } }], tick(100))
  expect(personSpoke(events, p.repo, { env: p.session }, 'rollout.updated')).toBe('yes')
  expect(personSpoke(events, p.repo, { env: p.session }, 'plan.approved')).toBe('yes')
  p.speak(
    [
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Should we widen with the new readings?' }] },
      },
    ],
    tick(300),
  )
  expect(personSpoke(events, p.repo, { env: p.session }, 'rollout.updated')).toBe('no')
  p.speak(TURNS['a written message'], tick(400))
  expect(personSpoke(events, p.repo, { env: p.session }, 'rollout.updated')).toBe('yes')
})

it.each([
  ['criterion.confirmed', 'criterion.confirmed', 'metric.read', 'rollout.updated'],
  ['metric.read', 'criterion.confirmed', 'learn.recorded', 'criterion.confirmed'],
  ['rollout.updated', 'metric.read', 'criterion.confirmed', 'criterion.confirmed'],
  ['frame.decided', 'criterion.confirmed', 'metric.read', 'plan.approved'],
] as const)('keeps one reply through %j, %j, %j, %j', (...kinds) => {
  const repo = tempDir()
  const home = tempDir()
  const folder = join(home, 'projects', projectFolder(repo))
  mkdirSync(folder, { recursive: true })
  const stamp = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()
  writeFileSync(join(folder, `${SESSION}.jsonl`), JSON.stringify({ ...asked, timestamp: stamp(2) }))
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: SESSION }
  const record = (event: NewEvent, second: number): RunEvent => ({
    ...event,
    schema: 'wholeloop/event@1',
    repo,
    run: 'change',
    at: stamp(second),
  })
  const events = [
    record(
      { type: 'plan.started', slug: SLUG, workType: 'fix', idea: 'Trim titles', issue: null },
      1,
    ),
  ]
  const facts = {
    'criterion.confirmed': {
      type: 'criterion.confirmed',
      confirmation: {
        criterion: 'Layout',
        met: true,
        note: 'Checked.',
        evidence: 'checked by the person',
        heard: 'yes',
      },
    },
    'metric.read': {
      type: 'metric.read',
      report: {
        metric: 'errors',
        when: 'current',
        value: 1,
        target: 'at most 5',
        state: 'value',
        channel: 'person',
        evidence: 'declared by the person',
        baseline: null,
        change: null,
        met: true,
      },
    },
    'rollout.updated': {
      type: 'rollout.updated',
      rollout: startingRollout('flag.checkout'),
      heard: 'yes',
    },
    'learn.recorded': { type: 'learn.recorded', decision: 'keep', success: [], heard: 'yes' },
    'frame.decided': { type: 'frame.decided', decision: 'go', note: 'Continue.', heard: 'yes' },
    'plan.approved': { type: 'plan.approved', hash: 'shown', heard: 'yes' },
  } as const satisfies Record<string, NewEvent>
  for (const [index, kind] of kinds.entries()) {
    expect(personSpoke(events, repo, { env })).toBe('yes')
    events.push({
      ...record(facts[kind], index + 3),
      replyAt: stamp(2),
      session: { client: 'claude', id: SESSION },
    } as RunEvent)
  }
  expect(personSpoke(events, repo, { env })).toBe('yes')
})

describe('a second decision', () => {
  it.each([
    [
      'decide',
      ['frame', 'decide', 'spaced-titles', 'hold', '--note', 'Wait for data.'],
      'Replaces go: Readers report it.',
    ],
    [
      'learn',
      ['learn', SLUG, '--decision', 'iterate', '--no-wait'],
      'Replaces keep: Readers stopped reporting it.',
    ],
  ] as const)('at %s names the one it replaces', async (step, args, line) => {
    const p = await at(step)
    expect((await p.act({})).code).toBe(0)
    const out = p.io()
    expect(await run([...args], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(line)
    const json = p.io()
    expect(await run([...args, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('\n')).replaces).toBeTruthy()
  })
})

describe('approvals none', () => {
  it('approves without a turn from the person', async () => {
    const p = await at('approve')
    expect(await run(['config', 'set', 'approvals', 'none'], p.io())).toBe(0)
    const result = await p.act()
    expect(result.code, result.err).toBe(0)
    expect(p.last()).toMatchObject({ type: 'plan.approved', by: 'agent' })
    expect(p.last()).not.toHaveProperty('heard')
  })
})

describe('the Claude Code records', () => {
  it.each([
    ['a written message', { role: 'person' }],
    ['an answer through the question tool', { role: 'other', answer: true }],
    ['a cancelled question', { role: 'other' }],
  ] as const)('read %s', (turn, expected) => {
    const entry = parseLine(JSON.stringify({ ...TURNS[turn][0], timestamp: later() }))
    expect(entry).toMatchObject(expected)
    if (!('answer' in expected)) expect(entry).not.toHaveProperty('answer')
  })
})
