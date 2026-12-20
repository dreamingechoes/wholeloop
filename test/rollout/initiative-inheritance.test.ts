// The initiative owns its flag even when a previously approved slice repeats its rollout.
import { writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { bodyHash, parseSpec } from '../../src/plan/spec.js'
import { releasePlan } from '../../src/release/launch.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, writeRunFile } from '../../src/state/store.js'
import { fakeGh, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const initiative = 'improve-titles'
const earlier = 'trim-titles'
const pr = { number: 7, url: 'https://github.com/example/fixture/pull/7' }
const rollout = `
## Rollout
Flag: flag.titles

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |
`
const duplicate = rollout.replace('25%', '50%')

async function fixture() {
  const repo = tempRepo()
  const store = tempDir()
  const gh = fakeGh()
  const prd = `# Improve titles\n${rollout}`
  appendEvent(store, initiative, repo, {
    type: 'plan.started',
    slug: initiative,
    kind: 'initiative',
  })
  appendEvent(store, initiative, repo, {
    type: 'plan.approved',
    hash: bodyHash(parseSpec(prd)),
    slices: [
      { slug: earlier, type: 'fix', delivers: 'Trim titles.' },
      {
        slug: SLUG,
        type: 'fix',
        delivers: 'Collapse spaces.',
        covers: { acceptance: [1], metrics: [], flag: 'titles' },
      },
    ],
  })
  writeRunFile(store, initiative, 'initiative.md', prd)
  appendEvent(store, earlier, repo, {
    type: 'plan.started',
    slug: earlier,
    partOf: { run: initiative, slug: initiative },
  })
  appendEvent(store, earlier, repo, {
    type: 'pr.merged',
    ...pr,
    commit: 'abc111',
    mergedAt: '2026-12-01T10:00:00Z',
  })
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, {
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
      FAKE_GH_VIEW: JSON.stringify({
        ...pr,
        state: 'MERGED',
        title: 'Collapse spaces',
        mergedAt: '2026-12-02T10:00:00Z',
        mergeCommit: { oid: 'abc222' },
      }),
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  expect((await invoke('config', 'add-check', 'test', 'npm test')).code).toBe(0)
  const started = await invoke('plan', 'start', SLUG, '--in', initiative, 'Collapse spaces')
  expect(started.code, started.err).toBe(0)
  const slice = () => {
    const state = findRun(store, repo, SLUG)
    if (!state) throw new Error('The slice was not recorded.')
    return state
  }
  return { repo, store, invoke, slice }
}

it('refuses the same rollout at check and approval before recording approval', async () => {
  const { repo, invoke, slice } = await fixture()
  writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'spec.md'), SPEC + duplicate)
  const message =
    'The spec cannot be approved yet:\n' +
    '- Initiative improve-titles owns the rollout of flag.titles. Remove the Rollout section because this slice inherits it.'
  for (const [command, code] of [
    ['check', 1],
    ['approve', 3],
  ] as const) {
    const result = await invoke('plan', command, SLUG)
    expect(result.code, result.err).toBe(code)
    expect(result.err.split('\nNext:')[0]).toBe(message)
  }
  expect(slice().specHash).toBeNull()
  writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'spec.md'), SPEC)
  expect((await invoke('plan', 'check', SLUG)).code).toBe(0)
})

it('releases an approved duplicate through the initiative and follows its rollout', async () => {
  const { repo, store, invoke, slice } = await fixture()
  // This is the recorded approval the release command must handle after the upgrade.
  appendEvent(store, slice().id, repo, { type: 'plan.approved', hash: 'approved' })
  writeRunFile(store, slice().id, 'spec.md', SPEC + duplicate)
  appendEvent(store, slice().id, repo, { type: 'pr.opened', ...pr })
  const planned = releasePlan({ root: repo, store, run: slice() })
  expect(planned.inherited).toBe(true)
  expect(planned.rollout?.steps[0]?.exposure).toBe(25)
  const released = await invoke('release', SLUG)
  expect(released.code, released.err).toBe(0)
  expect(released.out.split('\n')).toContain(
    "Warning: Ignoring the slice's Rollout section. Initiative improve-titles owns the rollout of flag.titles.",
  )
  expect(released.out.split('\n')).toContain(
    'Follow the rollout of initiative improve-titles through wl next.',
  )
  expect(slice().rollout).toBeUndefined()
  expect(findRun(store, repo, initiative)?.rollout?.flag).toBe('flag.titles')
  const json = await invoke('release', SLUG, '--json')
  expect(JSON.parse(json.out)).toMatchObject({
    warning:
      "Ignoring the slice's Rollout section. Initiative improve-titles owns the rollout of flag.titles.",
  })
  expect(JSON.parse(json.out)).not.toHaveProperty('rollout')
  expect(JSON.parse((await invoke('next', '--json')).out)).toMatchObject({
    kind: 'learn',
    slug: SLUG,
  })
  const learned = await invoke('learn', SLUG, '--no-wait')
  expect(learned.code, learned.err).toBe(0)
  expect(learned.out).toContain('wl-rollout improve-titles')
  expect(JSON.parse((await invoke('next', '--json')).out)).toMatchObject({ slug: initiative })
})
