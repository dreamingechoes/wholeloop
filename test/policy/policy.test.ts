// Real work and an isolated store show which decisions a grant can take without the person.
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { decidedAlone } from '../../src/plan/tracker-questions.js'
import { budgetProblem } from '../../src/policy/policy.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { openWorkFolder, specPath } from '../../src/workspace/paths.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { committedBuild, SLUG } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'document-title-rules'
const criterion = 'The guide is present'
const spec = `# Document titles

## Goal
Keep title rules in the guide.

## Acceptance criteria
- [ ] ${criterion} — checked by command "test -f README.md"

## Checks
test -f README.md
`
const files = {
  '.wholeloop/config.json': '{"worktrees":"off","checks":[{"name":"test","command":"true"}]}',
  'README.md': '# Titles\n',
}

function fixture(extra: Record<string, string> = {}) {
  const repo = tempRepo({ ...files, ...extra })
  const store = tempDir()
  async function invoke(...args: string[]) {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const seed = (tracker: boolean) => {
    const id = newRunId(slug)
    appendEvent(store, id, repo, {
      type: 'plan.started',
      slug,
      workType: 'fix',
      ...(tracker
        ? {
            tracker: {
              id: '12',
              title: 'Document titles',
              body: `## Acceptance criteria\n- [ ] ${criterion}`,
              url: 'https://tracker.invalid/12',
            },
          }
        : {}),
    })
    const file = specPath(repo, slug)
    openWorkFolder(repo, slug)
    writeFileSync(file, spec)
    return file
  }
  return { repo, store, invoke, seed }
}

it('bounds a grant, warns before expiry and renews or revokes in the person’s terminal', async () => {
  const { invoke, repo, store } = fixture()
  for (const point of ['rollout', 'confirm'])
    expect(await invoke('policy', 'grant', '--without-walls', '--points', point)).toMatchObject({
      code: 3,
      err: expect.stringContaining('stays with the person'),
    })
  expect(
    await invoke(
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'integrated',
      '--integration',
      'main',
    ),
  ).toMatchObject({ code: 3 })
  const noReply = memoryIo(repo, { WHOLELOOP_HOME: store, WHOLELOOP_HEADLESS: '1' })
  expect(await run(['policy', 'grant', '--without-walls'], noReply)).toBe(3)
  const granted = await invoke(
    'policy',
    'grant',
    '--without-walls',
    '--preset',
    'overnight',
    '--until',
    'draft',
    '--points',
    'spec,result',
    '--runs',
    '3',
    '--hours',
    '0.5,2',
    '--expires',
    '1',
    '--json',
  )
  expect(granted.code, granted.err).toBe(0)
  const { policy } = JSON.parse(granted.out)
  expect(policy).toMatchObject({
    points: ['spec', 'result'],
    attempts: 2,
    runs: 3,
    seconds: { run: 1800, day: 7200 },
    comment: false,
  })
  expect(policy).not.toHaveProperty('questions')
  expect((await invoke('policy', 'show')).out).toContain('expires within 24 hours')
  expect(JSON.parse((await invoke('status', '--json')).out).policy.warning).toContain(
    'expires within 24 hours',
  )
  expect(
    JSON.parse((await invoke('policy', 'extend', '--expires', '30', '--json')).out),
  ).toMatchObject({ active: true, policy: { id: policy.id } })
  expect(await invoke('policy', 'extend', '--expires', '31')).toMatchObject({ code: 2 })
  expect(JSON.parse((await invoke('policy', 'revoke', '--json')).out)).toMatchObject({
    active: false,
    policy: { revoked: true },
  })
})

it.each([
  ['no tracker item', false, {}, 'did not start from a tracker item'],
  [
    'repository approval',
    true,
    { 'AGENTS.md': 'Approvals: `spec-and-result`\n' },
    'AGENTS.md requires',
  ],
  ['matching tracker evidence', true, {}, null],
] as const)('checks a spec approval with %s', async (_name, tracker, extra, problem) => {
  const { invoke, seed } = fixture(extra)
  seed(tracker)
  expect((await invoke('policy', 'grant', '--without-walls', '--points', 'spec')).code).toBe(0)
  expect((await invoke('plan', 'check', slug)).code).toBe(0)
  const decision = await invoke('plan', 'approve', slug, '--by', 'policy', '--json')
  if (problem) {
    expect(decision).toMatchObject({ code: 3, out: expect.stringContaining(problem) })
    return
  }
  expect(decision.code, decision.err).toBe(0)
  expect(JSON.parse(decision.out).policy).toMatchObject({
    point: 'spec',
    heard: 'policy',
    evidence: expect.stringMatching(/^Checked spec [a-f0-9]{64} for tracker item 12\.$/),
  })
  expect((await invoke('status')).out).toContain('spec decided by policy')
  expect((await invoke('policy', 'report')).out).toContain('for tracker item 12.')
  expect(
    (await invoke('policy', 'override', slug, 'spec', '--note', 'Reviewed the rule.')).code,
  ).toBe(0)
  expect((await invoke('policy', 'report')).out).toContain(
    'Replaced by the person: Reviewed the rule.',
  )
})

it('checks result review and limits against the exact tree', async () => {
  const { invoke, seed, repo } = fixture()
  seed(true)
  expect((await invoke('plan', 'approve', slug)).code).toBe(0)
  expect((await invoke('build', 'start', slug)).code).toBe(0)
  writeFileSync(join(repo, 'README.md'), '# New title rules\nOne line.\n')
  expect((await invoke('check', '--for', slug)).code).toBe(0)
  const commit = [
    'build',
    'commit',
    slug,
    '--message',
    'fix: clarify title rules',
    '--by',
    'policy',
  ]
  await invoke('policy', 'grant', '--without-walls', '--points', 'result', '--forbid', 'README.md')
  expect(await invoke(...commit)).toMatchObject({
    code: 3,
    err: expect.stringContaining('does not allow changes to README.md'),
  })
  await invoke('policy', 'grant', '--without-walls', '--points', 'result', '--max-diff', '1')
  expect(await invoke(...commit)).toMatchObject({
    code: 3,
    err: expect.stringContaining('policy allows 1'),
  })
  await invoke('policy', 'grant', '--without-walls', '--points', 'result')
  expect(await invoke(...commit)).toMatchObject({
    code: 3,
    err: expect.stringContaining('recorded review'),
  })
  expect(
    (await invoke('policy', 'review', slug, '--finding', 'The wording needs a correction.')).code,
  ).toBe(0)
  expect(await invoke(...commit)).toMatchObject({
    code: 3,
    err: expect.stringContaining('no open finding'),
  })
  expect((await invoke('policy', 'review', slug)).code).toBe(0)
  expect((await invoke('policy', 'revoke')).code).toBe(0)
  expect(await invoke(...commit)).toMatchObject({
    code: 3,
    err: expect.stringContaining('revoked'),
  })
  await invoke('policy', 'grant', '--without-walls', '--points', 'result')
  const done = await invoke(...commit)
  expect(done.code, done.err).toBe(0)
  expect(done.out).toContain('result decided by policy')
  expect(done.out).toContain('Passing attempt 1 and clear review for tree')
})

it('records readiness with its proof in the fixture pull request', async () => {
  const { repo, store, gh, io } = await committedBuild()
  const invoke = async (...args: string[]) => {
    const out = io({ WHOLELOOP_HOME: store, PATH: `${gh.bin}${delimiter}${process.env.PATH}` })
    const code = await run(args, out)
    return { code, text: out.stdout.join('\n'), error: out.stderr.join('\n') }
  }
  expect(
    (await invoke('policy', 'grant', '--without-walls', '--until', 'draft', '--points', 'ready'))
      .code,
  ).toBe(0)
  expect((await invoke('pr', SLUG, '--ready', '--by', 'policy')).error).toContain(
    'endpoint is draft',
  )
  expect(
    (await invoke('policy', 'grant', '--without-walls', '--until', 'ready', '--points', 'ready'))
      .code,
  ).toBe(0)
  expect((await invoke('policy', 'review', SLUG)).code).toBe(0)
  const ready = await invoke('pr', SLUG, '--ready', '--by', 'policy')
  expect(ready.code, ready.error).toBe(0)
  expect(readFileSync(join(gh.bin, 'body.md'), 'utf8')).toMatch(
    /## Policy decisions\nDecided by a policy, and not by a person: ready\.\n\n<details>.+\n\n- ready decided by policy .+\. Passing attempt 1/,
  )
  expect((await invoke('policy', 'report', '--json')).text).toContain('"heard": "policy"')
  const override = ['policy', 'override', SLUG, 'ready', '--note', 'It needs another reader.']
  const { env } = io({ WHOLELOOP_HOME: store })
  await refusedElsewhere('policy/command 2', override, { cwd: repo, env })
  expect((await invoke(...override)).code).toBe(0)
})

it.each([
  [{ runs: 2, tokens: 0, seconds: 0 }, { tokens: 0, seconds: 0 }, 'daily run limit'],
  [
    { runs: 1, tokens: 99, seconds: 0 },
    { tokens: 10, seconds: 0 },
    'run reached its 10 output token',
  ],
  [
    { runs: 1, tokens: 100, seconds: 0 },
    { tokens: 9, seconds: 0 },
    'day reached its 100 output token',
  ],
  [{ runs: 1, tokens: 0, seconds: 49 }, { tokens: 0, seconds: 5 }, 'run reached its 5s'],
  [{ runs: 1, tokens: 0, seconds: 50 }, { tokens: 0, seconds: 0 }, 'day reached its 50s'],
  [{ runs: 1, tokens: null, seconds: 0 }, { tokens: null, seconds: 0 }, 'cost is unavailable'],
] as const)('reports the exhausted budget %#', (day, current, expected) => {
  expect(
    budgetProblem(
      { runs: 2, tokens: { run: 10, day: 100 }, seconds: { run: 5, day: 50 } },
      { day, current },
      true,
    ),
  ).toContain(expected)
})

it('takes default wall time from completed work of the allowed kind', async () => {
  const { invoke, store, repo } = fixture()
  for (const [kind, seconds] of [
    ['fix', 60],
    ['fix', 120],
    ['feat', 300],
  ] as const) {
    const id = newRunId('previous-change')
    appendEvent(
      store,
      id,
      repo,
      { type: 'plan.started', slug: 'previous-change', workType: kind },
      new Date('2026-01-01T00:00:00Z'),
    )
    appendEvent(
      store,
      id,
      repo,
      { type: 'pr.opened', url: 'https://tracker.invalid/pull/12', number: 12 },
      new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)),
    )
  }
  const result = await invoke('policy', 'grant', '--without-walls', '--json')
  expect(result.code, result.err).toBe(0)
  expect(JSON.parse(result.out).policy.seconds).toEqual({ run: 180, day: 720 })
  const overnight = await invoke(
    'policy',
    'grant',
    '--without-walls',
    '--preset',
    'overnight',
    '--json',
  )
  expect(JSON.parse(overnight.out).policy).toMatchObject({
    runs: 40,
    seconds: { run: 180, day: 7200 },
  })
})

it('leaves the questions of a plan to the person unless the grant says otherwise', async () => {
  const { invoke } = fixture()
  const grant = (...args: string[]) =>
    invoke('policy', 'grant', '--without-walls', '--until', 'draft', ...args)
  expect(await grant('--points', 'result', '--questions', 'model')).toMatchObject({ code: 2 })
  expect(await grant('--points', 'spec', '--questions', 'nobody')).toMatchObject({ code: 2 })
  expect((await grant('--points', 'spec', '--questions', 'person')).out).not.toContain('Questions')
  expect((await grant('--points', 'spec', '--questions', 'model')).code).toBe(0)
  expect((await invoke('policy', 'show')).out).toContain('Questions of a plan: the model takes')
  expect(
    decidedAlone(parseSpec('## Context\n- Decided without the person: Tabs? They stay.\n')),
  ).toEqual(['Tabs? They stay.'])
})
