// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { appendEvent, writeRunFile } from '../../src/state/store.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

import { call, fixture, plan, pr } from './fixture.js'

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
