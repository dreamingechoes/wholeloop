// wl cost reads what each step of a run cost from the client's session files (#130).
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseLine, projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { modelCosts, modelLine } from '../../src/cost/models.js'
import { measure, runSteps, stepWindows } from '../../src/cost/steps.js'
import { repoRoot } from '../../src/shared/git.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { appendEvent, newRunId, setEventSession } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { agent, at, lines, person, T0 } from './session-lines.js'

const SESSION = 'feed0001-session'

it('explains a recorded client without an adapter in cost and status', async () => {
  const repo = tempRepo()
  const store = tempDir()
  const id = newRunId('trim-names')
  setEventSession({ client: 'fixture-client', id: 'foreign-session' })
  try {
    appendEvent(store, id, repo, { type: 'plan.started', slug: 'trim-names' }, new Date(T0))
  } finally {
    setEventSession(null)
  }
  const reason = 'the session was recorded by fixture-client, which this wl has no adapter for'
  const call = async (...args: string[]) => {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    expect(await run(args, io)).toBe(0)
    return io.stdout.join('\n')
  }
  expect(await call('cost')).toContain(reason)
  expect(await call('cost', 'trim-names')).toContain(reason)
  expect(JSON.parse(await call('cost', 'trim-names', '--json')).steps[0]).toMatchObject({
    source: 'recorded',
    reason,
    tokens: null,
  })
  expect(await call('status')).toContain(reason)
  expect(JSON.parse(await call('status', '--json')).runs[0]).toMatchObject({
    sessionReason: reason,
  })
})

/** A plan and a build in one session, a response split over two entries, and one subagent. */
const MAIN = [
  person(0, '<command-message>wl-plan</command-message>\n<command-name>/wl-plan</command-name>'),
  agent(2, 'm1', 100),
  agent(3, 'm1', 150, 1),
  person(4, [{ type: 'tool_result', tool_use_id: 'm1-0', content: 'ok' }]),
  agent(10, 'm2', 50),
  person(20, 'approve'),
  agent(29, 'm3', 20, 1),
  agent(32, 'm4', 30),
  person(50, '<command-message>wl-build</command-message>\n<command-name>/wl-build</command-name>'),
  { ...person(51, [{ type: 'text', text: 'Base directory for this skill' }]), isMeta: true },
  agent(55, 'm5', 200, 2),
  agent(101, 'm6', 80),
  person(200, '<bash-input> git switch main</bash-input>'),
  person(201, '<bash-stdout>Switched</bash-stdout>'),
]
const SUBAGENT = [person(60, 'Read the layout'), agent(61, 'm7', 40, 1)]

const EVENTS: [number, NewEvent][] = [
  [5, { type: 'plan.started', slug: 'trim-names' }],
  [30, { type: 'plan.approved', hash: 'h' }],
  [60, { type: 'build.started', branch: 'feat/trim-names', base: 'main', limit: 3 }],
  [90, { type: 'check.recorded', attempt: 1, passed: true, tree: 't', checks: [] }],
  [95, { type: 'build.committed', commit: 'c0ffee' }],
  [100, { type: 'pr.opened', url: 'https://example.com/pr/7', number: 7 }],
]

/** A clean-up turn after the build, then the release, as a person runs it. */
const RELEASE_ENTRIES = [
  agent(202, 'm8', 528),
  person(300, '<bash-input> wl release trim-names</bash-input>'),
  agent(306, 'm9', 12),
]

/** A repository, a store with the run, and a client configuration holding its session. */
function setup(options: {
  recorded: boolean
  folder?: 'repo' | 'other'
  file?: boolean
  release?: boolean
}) {
  const repo = tempRepo()
  const root = repoRoot(repo) ?? repo
  const store = tempDir()
  const config = tempDir()
  const id = newRunId('trim-names')
  setEventSession(options.recorded ? { client: 'claude', id: SESSION } : null)
  const events: [number, NewEvent][] = options.release
    ? [
        ...EVENTS,
        [
          305,
          {
            type: 'pr.merged',
            url: 'https://example.com/pr/7',
            number: 7,
            commit: 'c0ffee',
            mergedAt: at(304),
          },
        ],
      ]
    : EVENTS
  for (const [seconds, event] of events)
    appendEvent(store, id, root, event, new Date(T0 + seconds * 1000))
  setEventSession(null)
  if (options.file !== false) {
    const folder = join(
      config,
      'projects',
      options.folder === 'other' ? '-elsewhere' : projectFolder(root),
    )
    mkdirSync(join(folder, SESSION, 'subagents'), { recursive: true })
    const main = options.release
      ? [...MAIN, ...RELEASE_ENTRIES].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
      : MAIN
    writeFileSync(join(folder, `${SESSION}.jsonl`), lines(main))
    writeFileSync(join(folder, SESSION, 'subagents', 'agent-a1.jsonl'), lines(SUBAGENT))
    // As written by the client at the session's last entry, not when the test ran.
    const written = new Date(T0 + 306_000)
    utimesSync(join(folder, `${SESSION}.jsonl`), written, written)
  }
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    WHOLELOOP_HOME: store,
    CLAUDE_CONFIG_DIR: config,
  }
  return { repo, env }
}

async function cost(options: Parameters<typeof setup>[0], json = false) {
  const { repo, env } = setup(options)
  const io = memoryIo(repo, env)
  expect(await run(['cost', 'trim-names', ...(json ? ['--json'] : [])], io)).toBe(0)
  return io.stdout.join('\n')
}

const TABLE = [
  "Cost of trim-names, from the client's session files:",
  '',
  'Step     Time  Messages  Tools  Output  Input  Cache write  Cache read',
  'plan      22s         2      2     250      8         4.0k       80.0k',
  'build     51s         1      3     320      6         3.0k       60.0k',
  'Steps  1m 13s         3      5     570     14         7.0k      140.0k',
  'Subagents: 1 thread, 40 output and 2 input tokens of the totals above.',
]
const TIME_NOTE =
  "Time is the client's working time, excluding pauses between the person's messages."

describe('wl cost', () => {
  it('reports each step from the session its events name, counting a split response once', async () => {
    expect(await cost({ recorded: true })).toBe([...TABLE, TIME_NOTE].join('\n'))
  })

  it('finds the session by repository and time for steps recorded without one', async () => {
    expect(await cost({ recorded: false })).toBe(
      [
        ...TABLE,
        '',
        `plan and build: read from session ${SESSION}, found by repository and time because no session was recorded with them. Each step's span comes from its recorded events either way.`,
        TIME_NOTE,
      ].join('\n'),
    )
  })

  it('shows a step it cannot read as unknown, with the reason, and its time from the record', async () => {
    const reason =
      'unknown, no session was recorded with it, and no client session in this repository covers it. Its time is from its first to its last event.'
    expect(await cost({ recorded: false, folder: 'other' })).toBe(
      [
        "Cost of trim-names, from the client's session files:",
        '',
        'Step    Time  Messages  Tools  Output  Input  Cache write  Cache read',
        'plan     25s         ?      ?       ?      ?            ?           ?',
        'build    40s         ?      ?       ?      ?            ?           ?',
        'Steps  1m 5s         ?      ?       ?      ?            ?           ?',
        '',
        `plan: ${reason}`,
        `build: ${reason}`,
        'The Steps row leaves out what is unknown.',
        TIME_NOTE,
      ].join('\n'),
    )
  })

  it('counts what falls between steps in no row', async () => {
    const text = await cost({ recorded: true, release: true })
    expect(text).toContain(
      [
        'release      6s         1      0      12      2         1.0k       20.0k',
        'Steps    1m 19s         4      5     582     16         8.0k      160.0k',
        'Subagents: 1 thread, 40 output and 2 input tokens of the totals above.',
        'Between steps, in no row: 1 turn, 528 output tokens.',
      ].join('\n'),
    )
    expect(await cost({ recorded: true })).not.toContain('Between steps')
  })

  it('prints wholeloop/cost@1 with --json, naming a recorded session with no file', async () => {
    const report = JSON.parse(await cost({ recorded: true, file: false }, true))
    expect(report.schema).toBe('wholeloop/cost@1')
    expect(report.steps.map((step: { step: string }) => step.step)).toEqual(['plan', 'build'])
    expect(report.steps[0]).toMatchObject({
      source: 'recorded',
      sessions: [{ client: 'claude', id: SESSION }],
      seconds: 25,
      tokens: null,
      reason: `the session it was recorded in, ${SESSION}, has no readable file`,
    })
  })

  it('counts one subagent thread once when it contributes to two steps', async () => {
    const { repo, env } = setup({ recorded: true })
    const file = join(
      env.CLAUDE_CONFIG_DIR,
      'projects',
      projectFolder(repo),
      SESSION,
      'subagents',
      'agent-a1.jsonl',
    )
    writeFileSync(file, lines([agent(24, 'm8', 5), ...SUBAGENT]))
    const io = memoryIo(repo, env)
    expect(await run(['cost', 'trim-names', '--json'], io)).toBe(0)
    const report = JSON.parse(io.stdout.join(''))
    expect(report.steps.map((step: { subagents: unknown }) => step.subagents)).toMatchObject([
      { threads: 1, tokens: { output: 5 } },
      { threads: 1, tokens: { output: 40 } },
    ])
    expect(report.total.subagents).toEqual({
      threads: 1,
      tokens: { output: 45, input: 4, cacheWrite: 2000, cacheRead: 40000 },
    })
  })

  it('keeps the original span in JSON and adds the sum of active turns', async () => {
    const report = JSON.parse(await cost({ recorded: true }, true))
    const { from, to, seconds, activeSeconds } = report.steps[0]
    expect({ from, to, seconds, activeSeconds }).toEqual({
      from: at(0),
      to: at(30),
      seconds: 32,
      activeSeconds: 22,
    })
  })
})

describe('step windows', () => {
  const event = (seconds: number, fields: NewEvent) =>
    ({ schema: 'wholeloop/event@1', at: at(seconds), run: 'r', repo: '/w', ...fields }) as RunEvent

  it('splits two steps sharing a turn at the earlier one’s last event', () => {
    const steps = runSteps([
      event(5, { type: 'plan.started', slug: 'trim-names' }),
      event(30, { type: 'plan.approved', hash: 'h' }),
      event(31, { type: 'build.started', branch: 'b', base: 'main', limit: 3 }),
      event(40, { type: 'pr.opened', url: 'u', number: 1 }),
    ])
    const entries = [
      parseLine(JSON.stringify(person(0, 'plan and build it'))),
      parseLine(JSON.stringify(agent(29, 'a', 1, 1))),
      parseLine(JSON.stringify(agent(35, 'b', 1, 1))),
    ].flatMap((entry) => (entry ? [entry] : []))
    const [plan, build] = stepWindows(steps, [entries, entries])
    expect(plan).toEqual({ from: T0, to: T0 + 30_000, sharedTurn: true })
    // No entry follows the last event, so the build ends with it.
    expect(build).toEqual({ from: T0 + 30_000, to: T0 + 40_001, sharedTurn: true })
  })

  it('stops at another run’s events in the same turn, so no entry counts twice (#153)', () => {
    // One /wl-plan message plans an initiative, then a slice of it, then, turns later, the next
    // slice: each plan starts after the other run's last event and ends before its next one.
    const slice = runSteps([
      event(100, { type: 'plan.started', slug: 'second' }),
      event(130, { type: 'plan.approved', hash: 'h' }),
    ])
    const entries = [
      person(
        0,
        '<command-message>wl-plan</command-message>\n<command-name>/wl-plan</command-name>',
      ),
      agent(10, 'a', 500, 1),
      agent(60, 'b', 700, 1),
      person(90, 'yes'),
      agent(110, 'c', 300, 1),
      agent(140, 'd', 20),
      agent(150, 'e', 900, 1),
    ]
      .map((entry) => parseLine(JSON.stringify(entry)))
      .flatMap((entry) => (entry ? [entry] : []))
    // The other run's events: its approval at 70s, and its build starting at 145s.
    const [plan] = stepWindows(slice, [entries], [[T0 + 20_000, T0 + 70_000, T0 + 145_000]])
    expect(plan).toEqual({ from: T0 + 90_000, to: T0 + 145_000 })
    expect(measure(entries, plan as { from: number; to: number }).tokens.output).toBe(320)
    // Without the other run's events, the plan reached back to the /wl-plan message.
    expect(stepWindows(slice, [entries])[0]?.from).toBe(T0)
  })

  it('counts the checks wl learn ran before the decision in the learn step (#153)', async () => {
    const steps = runSteps([
      event(1, { type: 'pr.merged', url: 'u', number: 1, commit: 'c', mergedAt: at(1) }),
      event(2, { type: 'learn.checked' }),
      event(9, { type: 'learn.recorded', decision: 'keep', success: [] }),
    ])
    expect(steps.map((step) => [step.name, step.first])).toEqual([
      ['release', at(1)],
      ['learn', at(2)],
    ])
  })

  it('names follow-ups in order', () => {
    const steps = runSteps([
      event(1, { type: 'build.started', branch: 'b', base: 'main', limit: 3 }),
      event(2, { type: 'build.reopened' }),
      event(3, { type: 'pr.updated', url: 'u', number: 1, commit: 'c' }),
      event(4, { type: 'build.reopened' }),
      event(5, { type: 'pr.merged', url: 'u', number: 1, commit: 'c', mergedAt: at(5) }),
      event(6, { type: 'learn.recorded', decision: 'keep', success: [] }),
    ])
    expect(steps.map((step) => step.name)).toEqual([
      'build',
      'follow-up 1',
      'follow-up 2',
      'release',
      'learn',
    ])
  })
})

describe('initiative and dropped work cost (#188)', () => {
  const approval: NewEvent = { type: 'plan.approved', hash: 'approved' }
  function fixture() {
    const repo = tempRepo()
    const store = tempDir()
    const config = tempDir()
    const folder = join(config, 'projects', projectFolder(repo))
    mkdirSync(folder, { recursive: true })
    const write = (session: string, entries: unknown[]) =>
      writeFileSync(join(folder, `${session}.jsonl`), lines(entries))
    const record = (slug: string, session: string, events: [number, NewEvent][]) => {
      setEventSession({ client: 'claude', id: session })
      for (const [second, event] of events)
        appendEvent(store, slug, repo, event, new Date(at(second)))
      setEventSession(null)
    }
    const read = async (...args: string[]) => {
      const io = memoryIo(repo, { WHOLELOOP_HOME: store, CLAUDE_CONFIG_DIR: config })
      expect(await run(['cost', ...args], io), io.stderr.join('\n')).toBe(0)
      return io.stdout.join('\n')
    }
    return { write, record, read }
  }

  it('counts an initiative, its revision and interleaved slices once across two sessions', async () => {
    const { write, record, read } = fixture()
    const other = 'feed0002-session'
    write(SESSION, [
      person(0, 'Plan the initiative'),
      agent(3, 'p1', 10),
      person(10, 'Plan the first slice'),
      agent(14, 's1', 30),
      person(20, 'Approve the initiative'),
      agent(24, 'p2', 20),
    ])
    write(other, [
      person(30, 'Plan the second slice'),
      agent(34, 's2', 40),
      person(40, 'Change the initiative'),
      agent(44, 'revision', 50),
    ])
    record('export-project', SESSION, [
      [2, { type: 'plan.started', slug: 'export-project', kind: 'initiative' }],
      [23, approval],
    ])
    record('export-first', SESSION, [
      [12, { type: 'plan.started', slug: 'export-first' }],
      [13, approval],
    ])
    record('export-second', other, [
      [32, { type: 'plan.started', slug: 'export-second' }],
      [33, approval],
    ])
    record('export-project', other, [[43, { ...approval, hash: 'revised' }]])
    const initiative = JSON.parse(await read('export-project', '--json'))
    expect(initiative.steps).toMatchObject([
      { step: 'plan', tokens: { output: 30 } },
      { step: 'revision', number: 1, tokens: { output: 50 } },
    ])
    expect(await read('export-project')).toContain('revision 1')
    const first = JSON.parse(await read('export-first', '--json'))
    const second = JSON.parse(await read('export-second', '--json'))
    expect([first.total.tokens.output, second.total.tokens.output]).toEqual([30, 40])
    expect(
      initiative.total.tokens.output + first.total.tokens.output + second.total.tokens.output,
    ).toBe(150)
    expect(JSON.parse(await read('--json')).total.tokens.output).toBe(150)
  })

  it('reports the steps and reason of a dropped run', async () => {
    const { write, record, read } = fixture()
    write(SESSION, [
      person(0, 'Plan the export'),
      agent(4, 'p1', 10),
      person(10, 'Build the export'),
      agent(14, 'b1', 20),
      person(20, 'Drop the export'),
      agent(24, 'd1', 30),
    ])
    record('export-csv', SESSION, [
      [2, { type: 'plan.started', slug: 'export-csv' }],
      [3, approval],
      [13, { type: 'build.started', branch: 'feat/export-csv', base: 'main', limit: 3 }],
      [23, { type: 'run.dropped', reason: 'The existing export is enough.' }],
    ])
    expect((await read('export-csv')).split('\n')).toContain(
      'Dropped: The existing export is enough.',
    )
    const report = JSON.parse(await read('export-csv', '--json'))
    expect(
      report.steps.map((step: { step: string; tokens: { output: number } }) => [
        step.step,
        step.tokens.output,
      ]),
    ).toEqual([
      ['plan', 10],
      ['build', 20],
      ['drop', 30],
    ])
    expect(report.dropped).toEqual({ reason: 'The existing export is enough.' })
    expect(await read()).toBe('export-csv (dropped): 60 output tokens\nTotal: 60 output tokens')
  })

  it('splits a shared release and learn turn at the merge and leaves a long pause out', async () => {
    const { write, record, read } = fixture()
    write(SESSION, [
      person(-20, 'Plan the export'),
      agent(-18, 'plan', 0),
      person(0, 'Release and check the change'),
      agent(3, 'release', 25),
      agent(4, 'release-finish', 5),
      agent(9, 'production-check', 20),
      person(2400, 'Keep it'),
      agent(2403, 'learn-decision', 15),
    ])
    record('export-csv', SESSION, [
      [-19, { type: 'plan.started', slug: 'export-csv' }],
      [4, { type: 'pr.merged', commit: 'c', url: 'u', number: 1, mergedAt: at(4) }],
      [8, { type: 'learn.checked' }],
      [2402, { type: 'learn.recorded', decision: 'keep', success: [] }],
    ])
    const report = JSON.parse(await read('export-csv', '--json'))
    expect(report.steps.slice(1)).toMatchObject([
      { step: 'release', sharedTurn: true, tokens: { output: 30 }, activeSeconds: 4 },
      { step: 'learn', sharedTurn: true, tokens: { output: 35 }, activeSeconds: 8 },
    ])
    expect(report.total.tokens.output).toBe(65)
    expect(await read('export-csv')).toMatch(/release +4s \(shared turn\)/)
  })
})

describe('reading Claude Code sessions', () => {
  it.each([
    ['a typed message', person(0, 'keep it'), { role: 'person' }],
    [
      'a skill',
      person(0, '<command-name>/wl-learn</command-name>'),
      { role: 'person', skill: 'wl-learn' },
    ],
    ['command output', person(0, '<bash-stdout>ok</bash-stdout>'), { role: 'other' }],
    ['an interruption', person(0, '[Request interrupted by user]'), { role: 'other' }],
    ['a tool result', person(0, [{ type: 'tool_result' }]), { role: 'other' }],
    ['a response', agent(0, 'm', 9, 2), { role: 'agent', message: 'm', toolCalls: 2 }],
  ])('classifies %s', (_, line, expected) => {
    expect(parseLine(JSON.stringify(line))).toMatchObject(expected)
  })

  it('skips lines it does not recognise', () => {
    expect(parseLine('not json')).toBeNull()
    expect(parseLine(JSON.stringify({ type: 'summary', timestamp: at(0) }))).toBeNull()
  })
})

it('keeps the same role list when parallel readers end in the opposite order', () => {
  const turns = ['tests', 'tests', 'correctness'].map((angle) => ({
    step: 'build' as const,
    angle,
    review: 'review-one',
    at: at(0),
    client: 'fixture',
    model: null,
    recorded: [],
    seconds: 1,
    tokens: 4,
  }))
  const [row] = modelCosts(turns)
  expect(row).toMatchObject({ readings: ['correctness', 'tests'], turns: 3, tokens: 12 })
  expect(modelCosts([...turns].reverse())).toEqual([row])
})

it('charges each replacement once and names the requested reader in both roles', () => {
  const change = {
    step: 'build' as const,
    at: at(0),
    client: 'backup',
    model: 'own',
    insteadOf: { client: 'first', model: 'requested' },
    recorded: [],
    seconds: 1,
    tokens: 4,
  }
  const costs = modelCosts([
    { ...change, review: 'review-one', angle: 'scope', refutes: true },
    { ...change, reserves: 'second look' },
  ])
  expect(costs.map(({ tokens }) => tokens)).toEqual([4, 4])
  expect(modelLine(costs).match(/instead of first requested/g)).toHaveLength(2)
  expect(costs[0]?.readings).toContain('second look at scope instead of first requested')
})
