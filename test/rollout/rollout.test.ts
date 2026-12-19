// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun, readRunFile, writeRunFile } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as git, repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const pr = 'https://github.com/example/fixture/pull/7'
const plan = `${SPEC}
## Success
- [ ] The checklist looks clear — checked by the person

## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| errors | guardrail | unverified — no baseline | at most 5% | metric.errors | one day | close after 100 requests |

## Rollout
Flag: flag.checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | Errors are low — checked by metric "errors" at most 5% | none |
| 100% | always | always | none |

## Launch
| Audience | Channel | Message |
| --- | --- | --- |
| support | weekly brief | Checkout will reach {percent}% of readers. |
`

async function prepareFixture(channel: 'command' | 'person' | 'client-tool', spec = plan) {
  const temp = tempDir()
  const exposureFile = join(temp, 'exposure')
  const errorFile = join(temp, 'errors')
  const touched = join(temp, 'template-ran')
  writeFileSync(exposureFile, '0%\n')
  writeFileSync(errorFile, '1%\n')
  const { repo, remote, gh, store, io } = await committedBuild({
    spec,
    bindings: {
      'flag.checkout': {
        channel,
        source:
          channel === 'command'
            ? 'cat "$EXPOSURE_FILE"'
            : channel === 'client-tool'
              ? 'fixture.exposure'
              : 'the flag dashboard',
        ...(channel === 'client-tool'
          ? { tool: { args: '{"flag":"checkout"}', value: '$.percent' } }
          : {}),
        change: 'printf "%s" "{percent}" > "$TEMPLATE_RAN" # {flag}',
      },
      'metric.errors': { channel: 'command', source: 'cat "$ERROR_FILE"' },
      'comms.support': { channel: 'repository-skill', source: 'prepare-brief' },
    },
  })
  let body: string | null = null
  let mergedAt: string | null = null
  const head = git(repo, 'git', ['rev-parse', 'HEAD'])
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const input = io({
      EXPOSURE_FILE: exposureFile,
      ERROR_FILE: errorFile,
      TEMPLATE_RAN: touched,
      FAKE_GH_VIEW: JSON.stringify({
        state: mergedAt ? 'MERGED' : 'OPEN',
        title: 'The checkout change',
        url: pr,
        mergedAt,
        mergeCommit: { oid: head },
        body,
      }),
      ...extra,
    })
    const code = await run(args, input)
    return { code, out: input.stdout.join('\n'), err: input.stderr.join('\n') }
  }
  return {
    repo,
    remote,
    temp,
    store,
    gh,
    exposureFile,
    errorFile,
    touched,
    invoke,
    reset() {
      body = null
      mergedAt = null
    },
    merge(edited: string) {
      body = edited
      mergedAt = '2026-12-01T10:00:00Z'
    },
  }
}

const reuse = (channel: 'command' | 'person') =>
  repeatFixture(
    () => prepareFixture(channel),
    ({ repo, remote, temp, store, gh }) => [repo, remote, temp, store, gh.bin],
  )
const commandFixture = reuse('command')
const personFixture = reuse('person')

async function fixture(channel: 'command' | 'person' | 'client-tool', spec = plan) {
  const ready =
    spec !== plan || channel === 'client-tool'
      ? await prepareFixture(channel, spec)
      : await (channel === 'command' ? commandFixture : personFixture)()
  ready.reset()
  return ready
}

const call = ['rollout', SLUG]
const decide = (decision: string, note: string) => [...call, '--decision', decision, '--note', note]

it('reads JSON paths and regular-expression captures from flag and metric commands', async () => {
  const f = await fixture('command')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  const formats = [
    ['$.reading', '{"reading":"0%"}', '{"reading":"1%"}'],
    ['re:Reading: (\\d+%)', 'Reading: 0%', 'Reading: 1%'],
  ] as const
  for (const [selector, flag, metric] of formats) {
    writeFileSync(f.exposureFile, flag)
    writeFileSync(f.errorFile, metric)
    for (const [point, file] of [
      ['flag.checkout', 'EXPOSURE_FILE'],
      ['metric.errors', 'ERROR_FILE'],
    ]) {
      const binding = await f.invoke([
        'config',
        'bind',
        point ?? '',
        'command',
        `printf "notice\\n" >&2; cat "$${file}"`,
        '--value',
        selector,
        '--user',
      ])
      expect(binding.code, binding.err).toBe(0)
    }
    const redefined = await f.invoke([
      'learn',
      SLUG,
      '--redefine',
      'errors',
      '--note',
      'The reader format changed.',
    ])
    expect(redefined.code, redefined.err).toBe(0)
    const reading = await f.invoke([...call, '--json'])
    expect(reading.code, reading.err).toBe(0)
    expect(JSON.parse(reading.out).rollout).toMatchObject({
      exposure: { percent: 0, evidence: 'observed' },
      criteria: expect.arrayContaining([
        expect.objectContaining({ kind: 'guardrail', value: '1 %', met: true }),
      ]),
    })
  }
})

it('offers a merged slice reader and asks for exposure only after declining it', async () => {
  const repo = tempRepo()
  const store = tempDir()
  const slug = 'improve-checkout'
  const slice = 'add-checkout-flag'
  appendEvent(store, slug, repo, { type: 'plan.started', slug, kind: 'initiative' })
  appendEvent(store, slug, repo, {
    type: 'plan.approved',
    hash: 'approved',
    slices: [
      {
        slug: slice,
        type: 'feat',
        delivers: 'Add the flag.',
        covers: { acceptance: [1], metrics: [], flag: 'checkout' },
      },
    ],
  })
  writeRunFile(store, slug, 'initiative.md', plan)
  appendEvent(store, slice, repo, {
    type: 'plan.started',
    slug: slice,
    partOf: { run: slug, slug },
  })
  appendEvent(store, slice, repo, {
    type: 'pr.merged',
    url: pr,
    number: 7,
    commit: 'abc',
    mergedAt: '2026-12-01T10:00:00Z',
  })
  writeRunFile(
    store,
    slice,
    'spec.md',
    `${SPEC}\n## Success\n- [ ] Endpoint accepts changes — checked by command \`curl -fsS -X POST https://fixture.invalid/api/flags/checkout\`\n- [ ] Flag exposure is visible — checked by command \`curl -fsS https://fixture.invalid/api/flags/checkout\`\n`,
  )
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    const code = await run(['rollout', slug, ...args], io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const offered = await invoke()
  const command =
    "wl config bind flag.checkout command 'curl -fsS https://fixture.invalid/api/flags/checkout' --change 'Set {flag} to {percent}% in the flag dashboard'"
  expect(offered.out).toContain(command)
  expect(offered.out).not.toContain('ask the person for the exposure')
  expect(JSON.parse((await invoke('--json')).out)).toMatchObject({
    bindingProposal: { slice, command },
  })
  expect((await invoke('--exposure', '0')).code).toBe(3)
  const declined = await invoke(
    '--decline-binding',
    '--note',
    'The dashboard is the source for this release.',
  )
  expect(declined.code, declined.err).toBe(0)
  expect(declined.out).toContain('ask the person for the exposure')
  expect(
    JSON.parse((await invoke('--exposure', '0', '--json')).out).rollout.exposure,
  ).toMatchObject({
    percent: 0,
    evidence: 'declared by the person',
  })
})

it('takes the merged launch edits and records only exposure read back at each step', async () => {
  const f = await fixture('command')
  const refused = await f.invoke(['pr', SLUG])
  expect(refused.code, refused.err).toBe(3)
  expect(refused.err).toContain('needs launch.md')
  expect(existsSync(f.gh.log)).toBe(false)
  const finish = await f.invoke(['build', 'finish', SLUG, '--json'])
  expect(finish.code, finish.err).toBe(0)
  const launch = JSON.parse(finish.out).launchFile
  expect(readFileSync(launch, 'utf8')).toContain('Checkout will reach {percent}% of readers.')
  const opened = await f.invoke(['pr', SLUG])
  expect(opened.code, opened.err).toBe(0)
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('## Launch notes')
  expect(body).toContain('## Before release')
  expect(body).toContain('- [ ] Set flag.checkout to 25%.')
  expect(body).toContain('- [ ] Send the launch message to support via weekly brief.')
  expect(body).toContain('- [ ] The checklist looks clear')
  f.merge(
    body
      .replace('Checkout will reach', 'The approved update reaches')
      .replace('[ ] Set flag.checkout', '[x] Set flag.checkout'),
  )
  const release = await f.invoke(['release', SLUG])
  expect(release.code, release.err).toBe(0)
  expect(release.out).toContain('The approved update reaches')
  expect(release.out).toContain('Warning: before-release items left unchecked:')
  expect(release.out).toContain('wl-rollout')
  expect((await f.invoke(['next'])).out).toContain('flag.checkout at unavailable, read exposure')
  const initial = await f.invoke([...call, '--json'])
  expect(initial.code, initial.err).toBe(0)
  expect(JSON.parse(initial.out).rollout).toMatchObject({
    step: null,
    exposure: { percent: 0, evidence: 'observed' },
    due: 'decide',
    criteria: expect.arrayContaining([
      expect.objectContaining({ kind: 'guardrail', value: '1 %', met: true }),
    ]),
  })

  expect(await f.invoke([...call, '--exposure', '25'])).toMatchObject({
    code: 3,
    err: `A command reads this flag.\nNext: record the person's decision with wl rollout ${SLUG} --decision widen --note "<why>", then read the flag back with wl rollout ${SLUG} --applied after they apply the change.`,
  })

  const widened = await f.invoke(decide('widen', 'The guardrail holds.'))
  expect(widened.code, widened.err).toBe(0)
  expect(
    JSON.parse((await f.invoke(['status', '--json'])).out).runs[0].decisionState.rollout,
  ).toMatch(/^[a-f0-9]{64}$/)
  expect(widened.out).toContain('Prepared change: printf "%s" "25"')
  expect(widened.out).toContain('prepare with prepare-brief')
  expect(widened.out).toContain('The approved update reaches 25%')
  expect(existsSync(f.touched)).toBe(false)
  expect((await f.invoke([...call, '--applied'])).err).toContain('the read-back was 0%')
  expect(JSON.parse((await f.invoke(['status', '--json'])).out).runs[0].rollout).toMatchObject({
    due: 'apply',
    steps: [],
    pending: { percent: 25, evidence: 'prepared' },
  })
  const sent = await f.invoke([...call, '--sent', 'support', '--note', 'In the weekly brief.'])
  expect(sent.code, sent.err).toBe(0)
  expect(sent.out).toContain('declared by the person')
  writeFileSync(f.exposureFile, '25%\n')
  const applied = await f.invoke([...call, '--applied', '--json'])
  expect(applied.code, applied.err).toBe(0)
  expect(JSON.parse(applied.out).rollout).toMatchObject({
    step: 1,
    pending: null,
    steps: [{ decision: 'widen', exposure: { percent: 25, evidence: 'observed' } }],
    sent: [{ audience: 'support', evidence: 'declared by the person' }],
  })
  writeFileSync(f.errorFile, '8%\n')
  const failed = await f.invoke(decide('widen', 'It should be fine.'))
  expect(failed.code).toBe(3)
  expect(failed.err).toContain('exit: Errors are low')
  const held = await f.invoke(decide('hold', 'Errors are above the limit.'))
  expect(held.code, held.err).toBe(0)
  expect(held.out).toContain('Decision: hold')
  expect((await f.invoke(['next'])).out).toContain('flag.checkout at 25% (step 1)')
  const rollback = await f.invoke(decide('rollback', 'The exit criteria failed.'))
  expect(rollback.code, rollback.err).toBe(0)
  expect(rollback.out).toContain('Prepared change: printf "%s" "0"')
  writeFileSync(f.exposureFile, '0%\n')
  expect((await f.invoke([...call, '--applied'])).code).toBe(0)
  expect(existsSync(f.touched)).toBe(false)
  const recorded = findRun(f.store, f.repo, SLUG)
  const notes = readRunFile(f.store, recorded?.id ?? '', 'release.md') ?? ''
  expect(notes).toContain('widen to 25% (observed)')
  expect(notes).toContain('rollback to 0% (observed)')
  expect(notes).toContain('Sent to support (declared by the person)')
  expect(notes).toContain('Approvals:')
})

it('requires the person for a decision and accepts a declared exposure only on the person channel', async () => {
  const f = await fixture('person')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'rollout-session.jsonl'),
    '{"type":"user","timestamp":"2026-12-01T00:00:00Z","message":{"content":"An earlier message."}}\n',
  )
  const refused = await f.invoke(decide('hold', 'The session inferred a hold.'), {
    CLAUDE_CONFIG_DIR: home,
    CLAUDE_CODE_SESSION_ID: 'rollout-session',
  })
  expect(refused.code).toBe(3)
  expect(refused.err).toContain('The person has not answered')
  expect((await f.invoke([...call, '--exposure', '0'])).code).toBe(0)
  expect((await f.invoke(decide('widen', 'I checked the guardrail.'))).code).toBe(0)
  expect((await f.invoke([...call, '--applied'])).code).toBe(3)
  const taken = await f.invoke([...call, '--applied', '--exposure', '25%', '--json'])
  expect(taken.code, taken.err).toBe(0)
  expect(JSON.parse(taken.out).rollout.steps[0].exposure).toEqual({
    percent: 25,
    channel: 'person',
    evidence: 'declared by the person',
  })
})

it('requests the native read-back for a client-tool flag after preparing a change', async () => {
  const f = await fixture('client-tool')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  expect((await f.invoke(decide('rollback', 'Keep the flag off.'))).code).toBe(0)
  const home = tempDir()
  const session = 'read-back'
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: session }
  const first = await f.invoke([...call, '--applied'], env)
  expect(first.code, first.err).toBe(3)
  expect(first.err).toContain('call fixture.exposure with {"flag":"checkout"}')
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  const request = readRun(f.store, id).find(({ type }) => type === 'integration.tool-requested')
  const time = Date.parse(request?.at ?? '')
  const at = (offset: number) => new Date(time + offset).toISOString()
  const dir = join(home, 'projects', 'example')
  mkdirSync(dir, { recursive: true })
  const records = [
    {
      type: 'assistant',
      timestamp: at(1),
      message: {
        content: [
          {
            type: 'tool_use',
            name: 'mcp__fixture__exposure',
            id: 'tool-call',
            input: { flag: 'checkout' },
          },
        ],
      },
    },
    {
      type: 'user',
      timestamp: at(2),
      message: {
        content: [{ type: 'tool_result', tool_use_id: 'tool-call', content: '{"percent":0}' }],
      },
    },
  ]
  writeFileSync(
    join(dir, `${session}.jsonl`),
    records.map((entry) => JSON.stringify(entry)).join('\n'),
  )
  const recorded = await f.invoke([...call, '--applied', '--json'], env)
  expect(recorded.code, recorded.out || recorded.err).toBe(0)
  expect(JSON.parse(recorded.out).rollout).toMatchObject({
    pending: null,
    steps: [
      {
        decision: 'rollback',
        exposure: {
          percent: 0,
          channel: 'client-tool',
          evidence: 'observed',
          call: { id: 'tool-call' },
        },
      },
    ],
  })
})

it('stores flag read and template together while rejecting placeholders that cannot be rendered', async () => {
  const f = await fixture('command')
  const bind = ['config', 'bind', 'flag.checkout', 'person', 'the flag dashboard', '--change']
  expect((await f.invoke([...bind, 'Set {percent}%'])).code).toBe(2)
  const template = 'Set {flag} to {percent}%.'
  const updated = await f.invoke([...bind, template, '--json'])
  expect(updated.code, updated.err).toBe(0)
  expect(JSON.parse(updated.out).integrations).toContainEqual({
    point: 'flag.checkout',
    channel: 'person',
    source: 'the flag dashboard',
    change: template,
  })
})

it('needs a separate confirmation for the person part and retains its note', async () => {
  const f = await fixture(
    'command',
    plan.replace('at most 5% | none', 'at most 5% and the person confirms the layout | none'),
  )
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('widen', 'Review the next step.'))).code).toBe(3)
  expect((await f.invoke(call)).out.split('\n')[0]).toContain('read 25%, last recorded 0%')
  expect(findRun(f.store, f.repo, SLUG)?.rollout?.steps).toEqual([])
  const driftHome = tempDir()
  mkdirSync(join(driftHome, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(driftHome, 'projects', 'example', 'rollout-drift.jsonl'),
    '{"type":"user","timestamp":"2026-12-01T00:00:00Z","message":{"content":"An earlier message."}}\n',
  )
  expect(
    await f.invoke(decide('adopt', 'Record existing exposure.'), {
      CLAUDE_CONFIG_DIR: driftHome,
      CLAUDE_CODE_SESSION_ID: 'rollout-drift',
    }),
  ).toMatchObject({ code: 3, err: expect.stringContaining('The person has not answered') })
  expect((await f.invoke(decide('restore', 'Return to the recorded flag setting.'))).out).toContain(
    'Prepared change: printf "%s" "0"',
  )
  expect(existsSync(f.touched)).toBe(false)
  writeFileSync(f.exposureFile, '0%\n')
  expect((await f.invoke([...call, '--applied'])).code).toBe(0)
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('adopt', 'I applied the 25% step.'))).code).toBe(0)
  expect(findRun(f.store, f.repo, SLUG)?.rollout?.steps.at(-1)).toMatchObject({
    correction: 'adopt',
    note: 'I applied the 25% step.',
    exposure: { percent: 25, evidence: 'observed' },
  })
  expect((await f.invoke(decide('widen', 'The evidence is still incomplete.'))).code).toBe(3)
  const shown = await f.invoke(call)
  expect(shown.out).toContain('wl confirm')
  const args = [
    'confirm',
    SLUG,
    '25% exit: Errors are low — checked by metric "errors" at most 5% and the person confirms the layout',
    '--note',
    'The layout fits.',
  ]
  const home = tempDir()
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'confirm-session.jsonl'),
    '{"type":"user","timestamp":"2020-01-01T00:00:00Z","message":{"content":"An old reply."}}\n',
  )
  expect(
    (await f.invoke(args, { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'confirm-session' }))
      .code,
  ).toBe(3)
  expect((await f.invoke(args)).code).toBe(0)
  const widened = await f.invoke(decide('widen', 'Both parts are met.'))
  expect(widened.code, widened.err).toBe(0)
  expect(widened.out).toContain('Checked by the person: The layout fits.')
  expect(widened.out).toContain('(observed)')
  expect((await f.invoke(['status'])).out).toContain('The layout fits.')
})

it('carries a manual Success confirmation to release and learn', async () => {
  const f = await fixture('person')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  expect(
    (
      await f.invoke([
        'confirm',
        SLUG,
        'The checklist looks clear',
        '--note',
        'All items are legible.',
      ])
    ).code,
  ).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  const release = await f.invoke(['release', SLUG])
  expect(release.out).toContain('Checked by the person: The checklist looks clear')
  const learn = await f.invoke(['learn', SLUG, '--no-wait'])
  expect(learn.out).toContain('checked by the person: All items are legible.')
})

it('asks for an unbound person metric and retains its declared comparison baseline', async () => {
  const withBounce = plan.replace(
    '\n\n## Rollout',
    '\n| bounce | guardrail | 8% (declared 2026-12-01 · dashboard) | at most 10% | person: dashboard | day | Friday |\n\n## Rollout',
  )
  const f = await fixture('command', withBounce)
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  expect((await f.invoke(call)).out).toContain(`wl learn ${SLUG} --metric bounce`)
  const value = await f.invoke(['learn', SLUG, '--metric', 'bounce', '--value', '0%', '--json'])
  expect(value.code, value.err).toBe(0)
  expect(JSON.parse(value.out).metrics[0]).toMatchObject({
    value: 0,
    evidence: 'declared by the person',
    baseline: { value: 8, provenance: expect.stringContaining('declared by the person') },
  })
  const widened = await f.invoke(decide('widen', 'The readings are within their limits.'))
  expect(widened.code, widened.err).toBe(0)
  expect(widened.out).toContain('(declared by the person)')
})

it.each(['direct', 'read first', 'changed command'] as const)(
  'records one reply with written baselines and a rollback check: %s',
  async (mode) => {
    const spec = plan
      .replace(
        'unverified — no baseline | at most 5%',
        'measured 2026-12-01 · metric.page-weight on https://example.com/post/ at 0%: 69132 bytes | at most baseline +5%',
      )
      .replace(
        '25% | always | Errors are low — checked by metric "errors" at most 5% | none',
        '10% | always | metric "errors" at most +5% over baseline and the person confirms the layout | the person sees a broken layout',
      )
      .replace('100% | always', '50% | 10% exit met')
      .replace(
        '\n\n## Rollout',
        '\n| bounce | guardrail | measured 2026-12-01 · dashboard, last 30 days: 90% | at most baseline (+0%) | person: dashboard | month | Friday |\n\n## Rollout',
      )
    const f = await fixture('command', spec)
    writeFileSync(f.errorFile, 'no data\n')
    expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
    expect((await f.invoke(['pr', SLUG])).code).toBe(0)
    f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
    expect((await f.invoke(['release', SLUG])).code).toBe(0)
    writeFileSync(f.errorFile, '70749 bytes\n')
    writeFileSync(f.exposureFile, '10%\n')
    expect((await f.invoke(decide('adopt', 'The existing step is 10%.'))).code).toBe(0)
    const shown = await f.invoke(call)
    const rule = '10% rollback: the person sees a broken layout'
    const exit =
      '10% exit: metric "errors" at most +5% over baseline and the person confirms the layout'
    expect(shown.out).toContain('70,749 bytes, +2.3% over 69,132 bytes, limit +5%')
    expect(shown.out).toContain('measured 2026-12-01')
    expect(shown.out).toContain(`wl confirm ${SLUG} '${rule}' --not --note`)
    expect(shown.out).not.toContain(`wl confirm ${SLUG} '50% entry: 10% exit met'`)
    const args = ['confirm', SLUG, rule, '--note', 'The layout is intact.']
    expect(await f.invoke(args)).toMatchObject({
      code: 3,
      err: expect.stringContaining('--not --note'),
    })
    expect((await f.invoke(['confirm', SLUG, exit, '--note', 'The layout is intact.'])).code).toBe(
      0,
    )
    const blocked = await f.invoke(decide('widen', 'Review what still blocks widening.'))
    expect(blocked.code).toBe(3)
    expect(blocked.err).not.toContain('exit: the person confirms the layout')
    expect(blocked.err).toContain(`wl confirm ${SLUG} '${rule}' --not --note`)
    expect(blocked.err).toContain(`wl learn ${SLUG} --metric bounce --value`)
    const home = tempDir()
    mkdirSync(join(home, 'projects', 'example'), { recursive: true })
    const sessionFile = join(home, 'projects', 'example', 'one-reply.jsonl')
    const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'one-reply' }
    const speak = () =>
      writeFileSync(
        sessionFile,
        JSON.stringify({
          type: 'user',
          timestamp: new Date(Date.now() + 1).toISOString(),
          message: { content: 'The layout is intact, bounce is 89%, and I decide to widen.' },
        }) + '\n',
      )
    const recordInputs = async () => {
      expect(
        (await f.invoke(['confirm', SLUG, exit, '--note', 'The layout is intact.'], session)).code,
      ).toBe(0)
      expect((await f.invoke([...args, '--not'], session)).code).toBe(0)
      const reading = await f.invoke(
        ['learn', SLUG, '--metric', 'bounce', '--value', '89%', '--json'],
        session,
      )
      expect(reading.code, reading.err).toBe(0)
      expect(JSON.parse(reading.out).metrics[0]).toMatchObject({
        baseline: {
          value: 90,
          unit: '%',
          provenance: expect.stringContaining('measured 2026-12-01 · dashboard'),
        },
        evidence: 'declared by the person',
      })
    }
    speak()
    await recordInputs()
    if (mode === 'changed command') {
      // The automatic reader changed after the reply. The refusal must name it, even
      // though the check and the bounce reading also changed the displayed criteria.
      writeFileSync(f.errorFile, '70750 bytes\n')
      const changed = await f.invoke(decide('widen', 'All criteria are met.'), session)
      expect(changed.code).toBe(3)
      expect(changed.err).toContain('The state changed:')
      expect(changed.err).toContain('70,750 bytes')
      expect(changed.err).not.toContain('the person sees a broken layout read')
      return
    }
    if (mode === 'read first') expect((await f.invoke(call, session)).code).toBe(0)
    const widened = await f.invoke(
      decide('widen', 'All criteria are met and the rollback does not apply.'),
      session,
    )
    expect(widened.code, widened.err).toBe(0)
    expect(widened.out).toContain('entry: 10% exit met · met')
    expect(findRun(f.store, f.repo, SLUG)?.rollout?.pending?.percent).toBe(50)
  },
)

it('names an ambiguous baseline in a previously approved plan', async () => {
  const f = await fixture('command')
  writeFileSync(f.errorFile, 'no data\n')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  // The earlier grammar accepted a labelled cell without extracting its comparison value.
  writeRunFile(
    f.store,
    id,
    'spec.md',
    plan.replace(
      'unverified — no baseline | at most 5%',
      'measured 2026-12-01 · dashboard: 1 request, 2 errors | at most baseline +5%',
    ),
  )
  writeFileSync(f.errorFile, '1%\n')
  const shown = await f.invoke(call)
  expect(shown.code, shown.err).toBe(0)
  expect(shown.out).toContain(
    'Metric errors: name one baseline number with its unit, using = before the comparison value in a compound cell.',
  )
})

it('compares with the baseline of a plan revised after its metric was first read', async () => {
  const relative = plan.replace(
    'Errors are low — checked by metric "errors" at most 5% | none',
    'metric "errors" at most +5% over baseline | checked by metric "errors" over baseline +5%, or the person sees a broken layout',
  )
  const f = await fixture('command', relative)
  writeFileSync(f.errorFile, 'no data\n')
  expect((await f.invoke(['build', 'finish', SLUG])).code).toBe(0)
  expect((await f.invoke(['pr', SLUG])).code).toBe(0)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  expect((await f.invoke(['release', SLUG])).code).toBe(0)
  // The first read pins the metric's definition while the plan still has no baseline.
  expect((await f.invoke(call)).code).toBe(0)
  const id = findRun(f.store, f.repo, SLUG)?.id ?? ''
  writeRunFile(
    f.store,
    id,
    'spec.md',
    relative.replace(
      'unverified — no baseline',
      'measured 2026-12-01 · dashboard, last 30 days: 4%',
    ),
  )
  writeFileSync(f.errorFile, '4.1%\n')
  writeFileSync(f.exposureFile, '25%\n')
  expect((await f.invoke(decide('adopt', 'The existing step is 25%.'))).code).toBe(0)
  const shown = await f.invoke(call)
  expect(shown.code, shown.err).toBe(0)
  expect(shown.out).toContain('+2.5% over 4%, limit +5%')
  expect(shown.out).toContain('measured 2026-12-01 · dashboard')
  expect(shown.out).toContain('rollback: checked by metric "errors" over baseline +5% · not met')
})
