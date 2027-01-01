// A correction belongs to the evidence that asked for it, even after the settings change.

import { expect, it } from 'vitest'
import { reportLines } from '../../src/run/command.js'
import { historyLines, recordedHistory } from '../../src/run/history.js'
import { failure } from '../review/qa-fixture.js'
import { enabled, evidence } from '../review/qa-gate-fixture.js'
import { ready, stateOf } from './review-fixture.js'

it('prints the two readings of a failed criterion from one run', async () => {
  const { f, slug } = await enabled()
  const { result, err } = await f.invoke(
    ['run', slug],
    evidence({ ...failure, command: 'test -f fixed' }),
  )
  const progress = err
    .split('\n')
    .filter((line: string) => line.startsWith('Started ') || line.startsWith('Ended '))
  expect(progress).toEqual([
    'Started Build 1  opencode fixture/local',
    'Ended Build 1  checks recorded  4 tokens',
    'Started QA 1  opencode fixture/reader',
    'Ended QA 1  sent back by reader-1 at titles.sh:1  16 tokens',
    'Started Build 2  opencode fixture/local',
    'Ended Build 2  checks recorded  4 tokens',
    'Started QA 2  opencode fixture/reader',
    'Ended QA 2  stopped: no progress, reader-1 at Part 1  16 tokens',
  ])
  const run = stateOf(f, slug)
  expect(run.gate?.qa?.reviews).toHaveLength(2)
  const flow = await f.invoke(['flow', slug])
  expect(result.history).toBeDefined()
  expect(flow.result.history).toEqual(result.history)
  const view = await f.invoke(['view'])
  expect(view.code, view.err).toBe(0)
  expect(view.result.work.find((item: { slug: string }) => item.slug === slug)?.history).toEqual(
    result.history,
  )
  const text = await f.text(['flow', slug])
  const expected = [
    'Plan 1  approved  8 tokens',
    '  opencode fixture/local',
    'Build 1  checks recorded  4 tokens',
    '  opencode fixture/local',
    'QA 1  sent back by reader-1 at titles.sh:1  16 tokens',
    '  opencode fixture/reader (breakdown, criteria, second look, tests)',
    'Build 2  checks recorded  4 tokens',
    '  opencode fixture/local',
    'QA 2  stopped: no progress, reader-1 at Part 1  16 tokens',
    '  opencode fixture/reader (criteria, second look, tests)',
  ].join('\n')
  expect(text.trim()).toEqual(`Recorded work\n${expected}`)
  expect(reportLines(result).join('\n')).toContain(expected)
  expect(expected.split('\n').every((line) => line.length <= 80)).toBe(true)
})

it('shows only what is known in a change without turn records', async () => {
  const { f, slug } = await ready()
  const run = stateOf(f, slug)
  const { headless: _, ...old } = run
  expect(recordedHistory(old)).toEqual([])
})

it('counts parallel readers once per turn, keeps the phase open and fits three rounds', async () => {
  const { f, slug } = await ready()
  const run = stateOf(f, slug)
  const control = run.headless
  if (!control) throw new Error('Expected the recorded planning turns.')
  const base = {
    step: 'build' as const,
    at: control.started,
    seconds: 1,
    recorded: [],
    client: 'reader',
    model: 'local',
    tokens: 6,
  }
  const questions = ['tests', 'correctness', 'security']
  const groups = ['qa-a', 'qa-b', 'qa-c'].flatMap((review) => [
    { ...base, client: 'writer' },
    ...questions.map((angle) => ({ ...base, review, angle })),
  ])
  const headless = {
    ...control,
    turns: groups,
    current: { step: 'build' as const, review: 'qa-c', at: control.started, angles: 3 },
  }
  const rows = recordedHistory({ ...run, headless })
  expect(rows.at(-1)).toMatchObject({ phase: 'QA', round: 3, current: true, tokens: 18 })
  const lines = historyLines(rows)
  expect(lines.length).toBeLessThanOrEqual(24)
  expect(lines.every((line) => line.length <= 80)).toBe(true)
  expect(
    recordedHistory({
      ...run,
      headless: { ...headless, turns: [...groups, { ...base, tokens: null, review: 'qa-c' }] },
    }).at(-1)?.tokens,
  ).toBeNull()
})

it('names the separate test reader at the start of QA', async () => {
  const { f, slug } = await enabled()
  const saved = await f.invoke(['config', 'set', 'qa-tests-model', 'coverage', '--user'])
  expect(saved.code, saved.err).toBe(0)
  const { err } = await f.invoke(['run', slug], evidence())
  expect(err.split('\n').filter((line: string) => line.startsWith('Started QA'))).toEqual([
    'Started QA 1  opencode fixture/reader, opencode coverage',
  ])
})
