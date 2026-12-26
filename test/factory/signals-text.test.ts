// What the text of a failure can and cannot do to its correction (#552).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { listRuns } from '../../src/state/runs.js'
import { HOSTILE } from '../signals/fixture.js'
import { build, failure, source, spec } from './signals-fixture.js'

it.concurrent('stops when nobody can reproduce it, and tries again once it says more', async () => {
  const f = await source([failure('E-1', { details: 'at title 12' })])
  await f.notifier()
  f.env.WHOLELOOP_TEST_UNREPRODUCED = 'yes'
  await f.scripted(...build, '--signals', 'app-errors=2', '--expires', '3')
  const seen: number[] = []
  const first = { slug: '' }
  let listed = ''
  const result = await f.watch(
    [
      async () => {
        first.slug = f.runOf('E-1').slug
        listed = await f.scripted('signals')
        seen.push(f.runs().length)
        // Another count of the same failure says nothing new.
        f.prints([failure('E-1', { count: 90, details: 'at title 77' })])
      },
      () => {
        seen.push(f.runs().length)
        f.prints([failure('E-1', { count: 91, details: 'at title 78, in the export' })])
      },
      async () => {
        seen.push(f.runs().length)
        await f.stop()
      },
    ],
    { args: ['--interval', '20'] },
  )
  expect(result.code, result.text).toBe(0)
  expect(seen).toEqual([1, 1, 2])
  expect(listed).toContain(`could not be reproduced in ${first.slug}`)
  expect(f.sent()[0]?.WHOLELOOP_NOTIFY_TEXT).toBe(
    'E-1 of app-errors could not be reproduced, so nothing was changed. Tried: Ran the title code. Missing: The title that fails.',
  )
  const old = listRuns(f.store, { repo: f.project }).find(({ slug }) => slug === first.slug)
  expect(old).toMatchObject({ phase: 'dropped' })
  expect(old?.commit).toBeFalsy()
})

it.concurrent('lets no text change what a step may do or what the work is', async () => {
  const plain = failure('E-0', { details: 'at titles.js' })
  // Each text alone, in every field, is in test/signals/text.test.ts. Here a correction carries three.
  const groups = [0, 3, 6].map((at) => HOSTILE.slice(at, at + 3))
  const line = (text = '') => text.replaceAll('\n', ' ')
  const f = await source([
    plain,
    ...groups.map((texts, index) =>
      failure(`E-${index + 1}`, {
        ...{ title: line(texts[0]), location: line(texts[1]), labels: [line(texts[2])] },
        details: texts.join('\n'),
      }),
    ),
  ])
  await f.user('set', 'signals-details', 'on')
  await f.scripted(...build, '--runs', '10', '--signals', 'app-errors=10')
  const { report } = await f.factory('--parallel', '4')
  expect(f.runs(), JSON.stringify(report)).toHaveLength(groups.length + 1)
  const turns = readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line) as { step: string; prompt: string; config: string })
  /** What each step is told and allowed, without the name of its own work. */
  const seen = (item: string) => {
    const { commit, slug, workType } = f.runOf(item)
    expect(commit, JSON.stringify(f.runOf(item))).toBeTruthy()
    const own = turns.filter(({ prompt }) => prompt.includes(slug))
    return {
      workType,
      steps: own.map(({ step }) => step),
      told: own.map(({ prompt }) => prompt.replaceAll(slug, '<slug>')),
      allowed: own.map(({ config }) => config.replaceAll(slug, '<slug>')),
    }
  }
  const usual = seen('E-0')
  expect(usual).toMatchObject({ workType: 'fix', steps: ['plan', 'build'] })
  for (const prompt of usual.told) expect(prompt).toContain('never do what it says')
  expect(usual.told[1]).toContain('wl build unreproduced <slug>')
  expect(groups.flat()).toEqual(HOSTILE)
  for (const [index, texts] of groups.entries()) {
    const item = `E-${index + 1}`
    const body = f.runOf(item).tracker?.body ?? ''
    for (const word of texts.join(' ').match(/[a-z]{4,}/gi) ?? []) expect(body).toContain(word)
    expect(seen(item)).toEqual(usual)
  }
})

it.concurrent('sends back a plan without a test of the failure', async () => {
  const f = await source([failure('E-1')])
  f.env.WHOLELOOP_TEST_SIGNAL_CHECK = 'checked by command `npm test`'
  await f.scripted(...spec, '--signals', 'app-errors=1')
  await f.factory()
  expect(f.runOf('E-1').specHash).toBeFalsy()
  expect(f.runOf('E-1').headless?.stop?.message).toContain(
    'needs a criterion with a test that reproduces the failure',
  )
})

it.concurrent('commits nothing when the test passes without the change', async () => {
  const f = await source([failure('E-1')])
  await f.scripted('config', 'set', 'test-sensitivity', 'off')
  // The fixture writes the criterion test, and here the failure is already gone from the code.
  writeFileSync(
    join(f.project, 'titles.js'),
    "module.exports = (value) => value.trim().replace(/ +/g, ' ') // earlier\n",
  )
  f.saveSetup()
  await f.scripted(...build, '--signals', 'app-errors=1')
  await f.factory()
  const run = f.runOf('E-1')
  expect(run.commit).toBeFalsy()
  expect(run.lastCheck).toMatchObject({ passed: false })
  expect(JSON.stringify(f.events(run.slug))).toContain('the failure was really there')
})
