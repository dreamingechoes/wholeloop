// Checkpoint dates, the pinned readings and the earlier impact come from recorded state.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { DAY_MS } from '../../src/learn/checkpoints.js'
import { checkpointDays } from '../../src/plan/checkpoint-days.js'
import { startingRollout } from '../../src/rollout/state.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun, readRunFile } from '../../src/state/store.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { run as git, repeatFixture, tempDir } from '../helpers/temp.js'

const plan = [
  SPEC,
  '## Measurement plan',
  '',
  '| Metric | Kind | Baseline | Target | Source | Window | Closing rule |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  '| signups | adoption | unverified — before launch | at least 1 | metric.signups | one week | close Friday |',
  '| errors | guardrail | unverified — before launch | at most 5% | metric.errors | one day | close after 100 requests |',
].join('\n')
const rollout = `
## Rollout
Flag: flag.checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 100% | always | always | none |
`
const pr = 'https://github.com/example/fixture/pull/7'
const learn = ['learn', SLUG, '--no-wait']

async function prepareFixture(
  options: {
    days?: string
    flag?: boolean
    person?: boolean
    age?: number
    /** The baseline and the target of signups. */
    signups?: string
    /** The command that reads the signups, when it is another one. */
    source?: string
  } = {},
) {
  const mergedAt = new Date(Date.now() - (options.age ?? 10) * DAY_MS).toISOString()
  const temporary = tempDir()
  const windows = join(temporary, 'windows')
  const tracked = join(temporary, 'tracked')
  const errors = `if [ -n "${'$'}{WHOLELOOP_CHECKPOINT_FROM:-}" ]; then
    printf '%s|%s|%s|%s\\n' "$WHOLELOOP_CHECKPOINT_FROM" "$WHOLELOOP_CHECKPOINT_TO" "$WHOLELOOP_METRIC_WINDOW" "$WHOLELOOP_METRIC_CLOSING_RULE" >> "$WINDOWS"
    printf '8%%\\n'
  else printf '1%%\\n'; fi`
  const signups =
    options.source ?? `if [ -z "${'$'}{WHOLELOOP_CHECKPOINT_FROM:-}" ]; then printf '2\\n'; fi`
  const measured = options.signups
    ? plan.replace('unverified — before launch | at least 1', options.signups)
    : plan
  const spec = `${measured}\n${options.days ? `Checkpoints: ${options.days}\n` : ''}${options.flag ? rollout : ''}`
  const f = await committedBuild({
    spec,
    bindings: {
      'metric.signups': options.person
        ? { channel: 'person', source: 'weekly report' }
        : { channel: 'command', source: signups },
      'metric.errors': { channel: 'command', source: errors },
      ...(options.flag
        ? {
            'tasks.track': {
              channel: 'command',
              source:
                'printf "%s|%s\\n" "$WHOLELOOP_TASK_KEY" "$WHOLELOOP_TASK_FILE" >> "$TRACKED"; printf "task 7\\n"',
            },
          }
        : {}),
    },
  })
  const head = git(f.repo, 'git', ['rev-parse', 'HEAD'])
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = f.io({
      WINDOWS: windows,
      TRACKED: tracked,
      FAKE_GH_VIEW: JSON.stringify({
        state: 'MERGED',
        title: 'The change',
        url: pr,
        mergedAt,
        mergeCommit: { oid: head },
      }),
      ...extra,
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  expect((await invoke(['pr', SLUG])).code).toBe(0)
  expect((await invoke(['release', SLUG])).code).toBe(0)
  return { ...f, temporary, mergedAt, windows, tracked, invoke }
}

const date = (anchor: string, days: number) =>
  new Date(Date.parse(anchor) + days * DAY_MS).toISOString()

const reuseFixture = (options: Parameters<typeof prepareFixture>[0]) =>
  repeatFixture(
    () => prepareFixture(options),
    ({ repo, remote, store, gh, temporary }) => [repo, remote, store, gh.bin, temporary],
  )
const fixtures = new Map<string, ReturnType<typeof reuseFixture>>()
function fixture(options: Parameters<typeof prepareFixture>[0] = {}) {
  const key = JSON.stringify(options)
  const existing = fixtures.get(key) ?? reuseFixture(options)
  fixtures.set(key, existing)
  return existing()
}

it('records the pinned window and orders failed guardrails ahead of metrics with no data', async () => {
  const f = await fixture({ days: 'D+1, D+30' })
  const next = await f.invoke(['next', '--json'])
  expect(JSON.parse(next.out)).toMatchObject({
    kind: 'learn',
    text: expect.stringMatching(/D\+1 was due \d{4}-\d\d-\d\d, 9 days ago/),
  })
  expect((await f.invoke(['config', 'bind', 'metric.errors', 'command', 'printf 0'])).code).toBe(0)
  const first = await f.invoke([...learn, '--json'])
  expect(first.code, first.err).toBe(0)
  const { checkpoints } = JSON.parse(first.out)
  expect(checkpoints.history).toMatchObject([
    {
      day: 1,
      window: { start: f.mergedAt, end: date(f.mergedAt, 1) },
      decision: null,
      impact: [
        { metric: 'errors', kind: 'guardrail', value: 8, met: false, baseline: { value: 1 } },
        { metric: 'signups', value: null, baseline: { value: 2 }, state: 'no data yet' },
      ],
    },
  ])
  expect(readFileSync(f.windows, 'utf8').trim()).toBe(
    `${f.mergedAt}|${date(f.mergedAt, 1)}|one day|close after 100 requests`,
  )
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'checkpoint.jsonl'),
    '{"type":"user","timestamp":"2020-01-01T00:00:00Z","message":{"content":"An old reply."}}\n',
  )
  const refused = await f.invoke([...learn, '--decision', 'continue', '--note', 'Wait for more.'], {
    CLAUDE_CONFIG_DIR: home,
    CLAUDE_CODE_SESSION_ID: 'checkpoint',
  })
  expect(refused.code).toBe(3)
  expect(refused.err).toContain('The person has not answered')

  const continued = await f.invoke([...learn, '--decision', 'continue', '--note', 'Wait for more.'])
  expect(continued.code, continued.err).toBe(0)
  expect(continued.out.indexOf('| Metric')).toBeLessThan(
    continued.out.indexOf('Recorded: continue.'),
  )
  expect(continued.out).toContain('Checkpoint D+30 is due')
  const status = await f.invoke(['status', '--json'])
  expect(JSON.parse(status.out).runs[0].decisionState.checkpoint).toMatch(/^[a-f0-9]{64}$/)
  expect(JSON.parse(status.out).runs[0].checkpoints).toMatchObject({
    next: { day: 30, due: date(f.mergedAt, 30), ready: false },
    history: [{ decision: 'continue' }],
  })
  const future = await f.invoke(['next', '--json'])
  expect(JSON.parse(future.out)).toMatchObject({
    followNow: false,
    text: expect.stringContaining('D+30 is due'),
  })
  expect((await f.invoke(learn)).out).toContain('Checkpoint D+30 is due')
})

it('says why a command has no number, and which variable is missing', async () => {
  const f = await fixture({
    days: 'D+1',
    source: 'echo "no address given" >&2; test -n "$SIGNUPS_PAGE" && echo 3',
  })
  const empty = await f.invoke(learn)
  expect(empty.code, empty.err).toBe(0)
  expect(empty.out).toContain('signups: command exited 1')
  expect(empty.out).toContain('no address given')
  expect(empty.out).toContain('The command reads SIGNUPS_PAGE, which has no value here.')
  const given = await f.invoke(learn, { SIGNUPS_PAGE: 'https://shop.example' })
  expect(given.out).not.toContain('command exited')
  expect(given.out).not.toContain('SIGNUPS_PAGE')
})

it('compares a target that says when it applies, and says when a reading has no unit', async () => {
  const f = await fixture({
    days: 'D+1, D+2',
    person: true,
    signups:
      'measured 2026-12-01 · dashboard: 1.61 visits per reader | at least +20% relative at full exposure',
  })
  const read = (value: string) => f.invoke([...learn, '--metric', 'signups', '--value', value])
  const reason =
    '2.1 has no unit, and the baseline is in visits per reader. Record it as "2.1 visits per reader".'
  expect((await read('2.1')).out).toContain(`unverified\n  ${reason}`)
  // The checkpoint keeps the reading, so it has to say it too.
  expect((await f.invoke(learn)).out).toContain(`signups: ${reason}`)
  expect((await read('2.1 visits per reader')).out).toContain('+30.43%')
  const met = await f.invoke(learn)
  expect(met.out).toMatch(/\| signups .*\| 30\.43% \|.*\| yes \|/)
  expect(met.out).not.toContain('has no unit')
})

it.each(['iterate', 'remove'] as const)(
  'carries zero and the reason into a chained %s plan',
  async (decision) => {
    const f = await fixture({ days: 'D+1, D+2', person: true })
    expect((await f.invoke(learn)).out).toContain('Ask the person for signups')
    expect((await f.invoke([...learn, '--metric', 'signups', '--value', '6'])).code).toBe(0)
    expect((await f.invoke(learn)).out).toMatch(/\| signups .*\| 6 \|/)
    const go = [...learn, '--decision', 'continue', '--note', 'See the second window.']
    await refusedElsewhere('learn/checkpoint 1', go, f.io())
    expect((await f.invoke(go)).code).toBe(0)
    const second = await f.invoke(learn)
    expect(second.out).toContain('Ask the person for signups')
    expect(second.out).not.toMatch(/\| signups .*\| 6 \|/)
    expect((await f.invoke([...learn, '--metric', 'signups', '--value', '0'])).code).toBe(0)
    expect((await f.invoke(learn)).out).toMatch(/\| signups .*\| 0 \|/)
    const final = await f.invoke([
      ...learn,
      '--decision',
      decision,
      '--note',
      'The second window had zero signups.',
    ])
    expect(final.code, final.err).toBe(0)
    expect(final.out).toContain('Next: plan it now with')
    expect(final.out).toContain(`--after ${SLUG}`)
    const next = JSON.parse((await f.invoke(['next', '--json'])).out)
    expect(next).toMatchObject({
      kind: 'plan',
      followNow: true,
      args: expect.stringContaining(`--after ${SLUG}`),
    })
    const follow = await f.invoke([
      'plan',
      'start',
      'follow-up-scope',
      '--after',
      SLUG,
      'Make the change follow the evidence.',
    ])
    expect(follow.code, follow.err).toBe(0)
    expect(follow.out).toContain('The second window had zero signups.')
    expect(follow.out).toMatch(/\| signups .*\| 0 \|/)
    const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
    const notes = readRunFile(f.store, id, 'release.md') ?? ''
    expect(notes).toContain('### D+1')
    expect(notes).toContain('### D+2')
    expect(notes).toContain(`Recorded: ${decision}`)
    expect(readFileSync(f.windows, 'utf8')).toContain(
      `${date(f.mergedAt, 1)}|${date(f.mergedAt, 2)}`,
    )
  },
)

it('uses the repository default and leaves following work for the person with chain off', async () => {
  const f = await fixture()
  expect((await f.invoke(['config', 'set', 'checkpoints', 'D+0,D+1'])).code).toBe(0)
  expect((await f.invoke(['config', 'set', 'chain', 'off'])).code).toBe(0)
  expect((await f.invoke(learn)).out).toContain('D+0')
  const final = await f.invoke([
    ...learn,
    '--decision',
    'remove',
    '--note',
    'Remove the failed change.',
  ])
  expect(final.out).toContain('Recorded: remove')
  expect(final.out).not.toContain('Next: plan it now')
  expect(JSON.parse((await f.invoke(['next', '--json'])).out).followNow).toBe(false)
})

function confirmFullExposure(f: Awaited<ReturnType<typeof fixture>>) {
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  const exposure = { percent: 100, channel: 'command' as const, evidence: 'observed' as const }
  const at = date(f.mergedAt, 2)
  appendEvent(f.store, id, f.repo, {
    type: 'rollout.updated',
    rollout: {
      ...startingRollout('flag.checkout'),
      step: 1,
      exposure,
      due: 'complete',
      steps: [
        {
          id: 'the-full-step',
          step: 1,
          decision: 'widen',
          at,
          note: 'Ready for full exposure.',
          exposure,
          messages: [],
        },
      ],
    },
  })
  return { id, at }
}

it('anchors at verified full exposure and tracks a kept flag removal once', async () => {
  const f = await fixture({ days: 'D+0', flag: true })
  expect((await f.invoke(learn)).out).toContain(
    'Waiting for an observed or declared step at full exposure.',
  )
  const { id, at } = confirmFullExposure(f)
  expect(
    JSON.parse((await f.invoke(['status', '--json'])).out).runs[0].checkpoints.next,
  ).toMatchObject({ day: 0, due: at })
  expect((await f.invoke(learn)).code).toBe(0)
  const keep = [...learn, '--decision', 'keep', '--note', 'The person wants to keep it.', '--json']
  const result = await f.invoke(keep)
  expect(result.code, result.err).toBe(0)
  const { followUp } = JSON.parse(result.out)
  expect(followUp).toMatchObject({ evidence: 'observed', detail: 'task 7' })
  expect(readFileSync(followUp.file, 'utf8')).toContain('Remove flag.checkout')
  expect((await f.invoke(keep)).code).toBe(0)
  expect(readFileSync(f.tracked, 'utf8').trim()).toBe(`${id}:remove-flag|${followUp.file}`)
})

it('verifies a client-tool tracker call against the prepared flag removal and its stable key', async () => {
  const f = await fixture({ days: 'D+0', flag: true })
  const { id } = confirmFullExposure(f)
  const tracker = await f.invoke([
    'config',
    'bind',
    'tasks.track',
    'tool',
    'fixture.track_task',
    '--args',
    '{"key":"{task-key}","title":"Remove checkout flag"}',
    '--value',
    '$.id',
  ])
  expect(tracker.code, tracker.err).toBe(0)
  expect((await f.invoke(learn)).code).toBe(0)
  const kept = await f.invoke([
    ...learn,
    '--decision',
    'keep',
    '--note',
    'Keep the behavior.',
    '--json',
  ])
  expect(kept.code, kept.err).toBe(0)
  expect(JSON.parse(kept.out).followUp.evidence).toBe('prepared')

  const home = tempDir()
  const session = 'track-flag-removal'
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: session }
  const pending = await f.invoke(learn, env)
  const args = { key: `${id}:remove-flag`, title: 'Remove checkout flag' }
  expect(pending.out).toContain(`call fixture.track_task with ${JSON.stringify(args)}`)
  const requested = readRun(f.store, id).find(({ type }) => type === 'integration.tool-requested')
  const time = Date.parse(requested?.at ?? '')
  const folder = join(home, 'projects', 'example')
  mkdirSync(folder, { recursive: true })
  const records = [
    {
      type: 'assistant',
      timestamp: new Date(time + 1).toISOString(),
      message: {
        content: [
          { type: 'tool_use', id: 'track-call', name: 'mcp__fixture__track_task', input: args },
        ],
      },
    },
    {
      type: 'user',
      timestamp: new Date(time + 2).toISOString(),
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'track-call',
            content: '{"id":"TASK-42","extra":"unrelated text"}',
          },
        ],
      },
    },
  ]
  writeFileSync(
    join(folder, `${session}.jsonl`),
    records.map((entry) => JSON.stringify(entry)).join('\n'),
  )
  const recorded = await f.invoke([...learn, '--json'], env)
  expect(recorded.code, recorded.err).toBe(0)
  expect(JSON.parse(recorded.out).followUp).toMatchObject({
    evidence: 'observed',
    detail: 'TASK-42',
    call: { id: 'track-call', session: { client: 'claude', id: session } },
  })
  expect(JSON.stringify(readRun(f.store, id))).not.toContain('unrelated text')
})

it.each(['D+7, D+7', 'D+30, D+7', 'D+-1', 'eventually'])(
  'rejects invalid checkpoint days %s',
  (value) => {
    expect(checkpointDays(value)).toBeNull()
  },
)
