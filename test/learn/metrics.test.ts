// Metric comparisons use the same pinned definition from the first reading through learn (#305).
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import {
  meetsTarget,
  metricValue,
  parseTarget,
  targetLine,
  uncompared,
} from '../../src/metrics/value.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const pr = { url: 'https://github.com/example/fixture/pull/7', number: 7 }
const head = 'aabbccddee'
const merged = JSON.stringify({
  ...pr,
  state: 'MERGED',
  title: 'Trim titles',
  headRefOid: head,
  mergedAt: '2026-12-01T10:00:00Z',
  mergeCommit: { oid: 'cafebabe' },
})

const spec = (target: string) =>
  `${SPEC}\n## Success\n- [ ] Signups improve — checked by metric "signup-rate" ${target}\n\n## Measurement plan\n| Metric | Kind | Baseline | Target | Source | Window | Closing rule |\n| --- | --- | --- | --- | --- | --- | --- |\n| signup-rate | adoption | unverified — no baseline | ${target} | metric.signup-rate | one week | close Friday |\n`

async function service(initial: string) {
  let reading = initial
  const paths: string[] = []
  const server = createServer((request, response) => {
    paths.push(request.url ?? '')
    response.end(request.url === '/rebound' ? '9%' : reading)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    paths,
    set: (value: string) => (reading = value),
    close: () => server.close(),
  }
}

it.each([
  ['at most 5', 5, null, true],
  ['at least 5', 4, null, false],
  ['up 20%', 12, 10, true],
  ['at most baseline +5%', 105, 100, true],
  ['at most +5% over baseline', 106, 100, false],
  ['at most baseline (+0%)', 100, 100, true],
  ['at least +20% relative', 120, 100, true],
  ['over baseline +5%', 105, 100, false],
  ['over baseline +5%', 106, 100, true],
  ['above baseline (+5%)', 102.3, 100, false],
  ['down 20%', 6, 8, true],
  ['up 20%', 2, 0, null],
] as const)('compares %s with %s and baseline %s', (target, value, baseline, expected) => {
  expect(parseTarget(target)).not.toBeNull()
  expect(meetsTarget({ value }, baseline === null ? null : { value: baseline }, target)).toBe(
    expected,
  )
})

// What a target says about when to read it is for the rollout and the checkpoints.
it.each([
  ['at least +20% relative at full exposure', 'at least +20% relative'],
  ['at least +20% relative (at 100% exposure)', 'at least +20% relative'],
  ['at most baseline +5% at every exposure', 'at most baseline +5%'],
  ['over baseline +5% at 50% exposure', 'over baseline +5%'],
  ['up 20%, by D+30', 'up 20%'],
  ['at least 30% at D+30', 'at least 30%'],
  ['at most 5 at the D+7 checkpoint', 'at most 5'],
] as const)('compares %s as %s', (written, plain) => {
  expect(parseTarget(written)).toEqual(parseTarget(plain))
  for (const value of [4, 5, 5.2, 6, 30, 40]) {
    const [now, before] = [
      { value, unit: '%' },
      { value: 5, unit: '%' },
    ]
    expect(meetsTarget(now, before, written)).toBe(meetsTarget(now, before, plain))
    expect(targetLine(written, before)).toEqual(targetLine(plain, before))
  }
})

it('keeps a unit of several words, and does not take a comparison for one', () => {
  expect(parseTarget('at most 5 visits by card')).toMatchObject({ unit: 'visits by card' })
  expect(parseTarget('at least 30% of readers')).toMatchObject({ unit: '% of readers' })
  expect(parseTarget('at least 20% relative to last month')).toBeNull()
})

it.each([
  [
    1.68,
    undefined,
    'visits per reader',
    'at least +20% relative',
    '1.68 has no unit, and the baseline is in visits per reader. Record it as "1.68 visits per reader".',
  ],
  [
    30,
    undefined,
    '%',
    'at least 40%',
    '30 has no unit, and the target is in %. Record it as "30%".',
  ],
  [3, 'ms', 's', 'up 20%', '3 is in ms, and the baseline is in s. Record it in s.'],
  [
    3,
    'ms',
    undefined,
    'up 20%',
    '3 is in ms, and the baseline has no unit. Record the number without a unit.',
  ],
  [3, '%', '%', 'much higher', 'wl cannot read the target "much higher". It reads at least 30%'],
] as const)('says why %s %s was not compared with %s', (value, unit, before, target, reason) => {
  const reading = { value, unit, baseline: { value: 5, unit: before }, target, met: null }
  expect(meetsTarget(reading, reading.baseline, target)).toBeNull()
  expect(uncompared(reading)).toContain(reason)
  // Without a number, or with a result, there is nothing to explain.
  expect(uncompared({ ...reading, value: null })).toBeNull()
  expect(uncompared({ ...reading, met: true })).toBeNull()
})

it('distinguishes numbers, including zero, from text without a reading', () => {
  expect(metricValue('0')).toEqual({ value: 0 })
  expect(metricValue('3.1%')).toEqual({ value: 3.1, unit: '%' })
  expect(metricValue('No records match')).toBeNull()
  expect(metricValue('')).toBeNull()
})

it('binds points in config and refuses unbound metrics or unreadable Success targets', async () => {
  const repo = tempRepo({
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
  })
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: tempDir() }
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    return { code: await run(args, io), out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  await invoke('plan', 'start', SLUG, 'Trim titles')
  writeFileSync(specPath(repo, SLUG), spec('at least 3%'))
  expect((await invoke('plan', 'approve', SLUG)).err).toContain(
    'Metric metric.signup-rate is unbound',
  )
  expect(
    (await invoke('config', 'bind', 'metric.signup-rate', 'command', "printf '3%' ")).code,
  ).toBe(0)
  expect((await invoke('config', 'bind', 'metric.failures', 'person', 'weekly report')).code).toBe(
    0,
  )
  const show = await invoke('config', 'show', '--json')
  expect(JSON.parse(show.out).bindings).toEqual([
    { point: 'metric.failures', channel: 'person', source: 'weekly report' },
    { point: 'metric.signup-rate', channel: 'command', source: "printf '3%'" },
  ])
  writeFileSync(specPath(repo, SLUG), spec('much higher'))
  expect((await invoke('plan', 'approve', SLUG)).err).toContain('unreadable target: much higher')
  for (const target of ['at most 5%', 'at least 3%', 'down 15%', 'up 30%']) {
    writeFileSync(specPath(repo, SLUG), spec(target))
    expect((await invoke('plan', 'approve', SLUG)).code).toBe(0)
  }
})

it('pins the baseline reader, rehearses on the preview, and records the latest metric for status', async () => {
  const production = await service('old output\n0%\n')
  const preview = await service('3.9%\n')
  try {
    const { io, store, repo } = await committedBuild({
      spec: spec('up 20%'),
      site: production.origin,
      bindings: {
        'metric.signup-rate': {
          channel: 'command',
          source: `curl -fsS ${production.origin}/value`,
        },
      },
    })
    const opened = io()
    expect(await run(['pr', SLUG, '--json'], opened)).toBe(0)
    expect(JSON.parse(opened.stdout.join('')).metrics[0]).toMatchObject({
      when: 'baseline',
      value: 0,
      unit: '%',
      state: 'value',
      baseline: { value: 0, provenance: expect.stringContaining('· command') },
    })
    production.set('3.1%\n')
    const baseline = io()
    expect(await run(['learn', SLUG, '--baseline', '--json'], baseline)).toBe(0)
    expect(JSON.parse(baseline.stdout.join('')).metrics[0].baseline.value).toBe(3.1)
    expect(production.paths).toEqual(['/value', '/value'])

    const previewFile = join(tempDir(), 'preview.json')
    writeFileSync(
      previewFile,
      JSON.stringify({
        deployments: [{ id: 1 }],
        statuses: {
          1: [{ state: 'success', environment_url: preview.origin }],
        },
      }),
    )
    const rehearsal = io({
      FAKE_GH_PREVIEW: previewFile,
      FAKE_GH_VIEW: JSON.stringify({ ...pr, state: 'OPEN', headRefOid: head }),
    })
    expect(await run(['learn', SLUG, '--rehearse', '--json'], rehearsal)).toBe(0)
    expect(JSON.parse(rehearsal.stdout.join('')).metrics[0]).toMatchObject({
      when: 'preview',
      value: 3.9,
      met: true,
    })
    expect(preview.paths).toEqual(['/', '/value'])
    expect(production.paths).toEqual(['/value', '/value'])

    expect(await run(['release', SLUG], io({ FAKE_GH_VIEW: merged }))).toBe(0)
    expect(
      await run(
        [
          'config',
          'bind',
          'metric.signup-rate',
          'command',
          `curl -fsS ${production.origin}/rebound`,
        ],
        io(),
      ),
    ).toBe(0)
    production.set('3.9%\n')
    const learned = io()
    expect(await run(['learn', SLUG, '--no-wait', '--json'], learned)).toBe(0)
    expect(JSON.parse(learned.stdout.join(''))).toMatchObject({
      success: [{ status: 'passed' }],
      metrics: [
        {
          when: 'current',
          value: 3.9,
          baseline: { value: 3.1 },
          evidence: 'observed',
          target: 'up 20%',
          met: true,
        },
      ],
    })
    expect(production.paths.at(-1)).toBe('/value')
    const status = io()
    expect(await run(['status', '--json'], status)).toBe(0)
    expect(JSON.parse(status.stdout.join('')).runs[0].metrics[0]).toMatchObject({
      value: 3.9,
      met: true,
    })

    const redefine = io()
    expect(
      await run(
        ['learn', SLUG, '--redefine', 'signup-rate', '--note', 'The endpoint moved', '--json'],
        redefine,
      ),
    ).toBe(0)
    expect(JSON.parse(redefine.stdout.join('')).metrics[0]).toMatchObject({
      value: 9,
      baseline: { value: null, provenance: 'unverified — definition changed' },
      met: null,
    })
    const id = findRun(store, repo, SLUG)?.id ?? ''
    expect(readRun(store, id)).toContainEqual(
      expect.objectContaining({ type: 'metric.defined', note: 'The endpoint moved' }),
    )
  } finally {
    production.close()
    preview.close()
  }
})

it.each([
  ["printf 'waiting for data'", 'no data'],
  ["printf 'service denied access'; exit 7", 'failed'],
] as const)('records a %s response with state %s', async (source, state) => {
  const { io } = await committedBuild({
    spec: spec('at least 3%'),
    bindings: { 'metric.signup-rate': { channel: 'command', source } },
  })
  const output = io()
  expect(await run(['pr', SLUG, '--json'], output)).toBe(0)
  const metric = JSON.parse(output.stdout.join('')).metrics[0]
  expect(metric).toMatchObject({
    value: null,
    state,
    baseline: { value: null },
    evidence: 'observed',
  })
  if (state === 'failed') expect(metric.detail).toContain('service denied access')
})

it('records a person-supplied zero as a declared baseline', async () => {
  const { io } = await committedBuild({
    spec: spec('at least 3%'),
    bindings: { 'metric.signup-rate': { channel: 'person', source: 'weekly report' } },
  })
  const waiting = io()
  expect(await run(['pr', SLUG, '--json'], waiting)).toBe(0)
  expect(JSON.parse(waiting.stdout.join('')).metrics[0]).toMatchObject({
    state: 'waiting',
    detail: 'weekly report',
  })
  const supplied = io()
  expect(
    await run(
      ['learn', SLUG, '--baseline', '--metric', 'signup-rate', '--value', '0%', '--json'],
      supplied,
    ),
  ).toBe(0)
  expect(JSON.parse(supplied.stdout.join('')).metrics[0]).toMatchObject({
    value: 0,
    evidence: 'declared by the person',
    baseline: { value: 0, unit: '%', provenance: 'declared by the person' },
  })
})
