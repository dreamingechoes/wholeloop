// A brief, its change and the checked tree must all exist before the preset counts.

import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { startPlan } from '../../src/plan/start.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { angle, brief, finish, QUESTION, read, SESSION, SLUG } from '../discover/angles-fixture.js'
import { memoryIo } from '../helpers/io.js'
import { evidence } from '../review/qa-gate-fixture.js'
import { fixture, slug } from './headless-fixture.js'
import { APPROVE, APPROVE_RESULT, grant } from './recovery-fixture.js'

it.each([true, false])('takes the research to the commit with full, person: %s', async (person) => {
  const f = await fixture(person ? 'spec-and-result' : 'none')
  const set = await f.invoke(['config', 'set', 'flow', 'full', '--user'])
  expect(set.code).toBe(0)
  const open = await f.invoke(['discover', 'start', SLUG, QUESTION], SESSION)
  expect(open.result.angles).toBeDefined()
  await angle(f, 'code', 'repository', 'What does the code do?')
  await angle(f, 'outside', 'web', 'What do readers expect?')
  const answers = await read(f, {
    code: {
      findings: [{ at: 'titles.js:1', note: 'It trims spaces at the ends.', matters: true }],
    },
    outside: { missing: 'No outside source mentions the change.' },
  })
  expect(answers.code, JSON.stringify(answers.result)).toBe(0)
  const done = await finish(f, brief(['It trims spaces at the ends. Source: titles.js:1']))
  expect(done.code, JSON.stringify(done.result)).toBe(0)
  const [item] = QUEUE
  // Only a task with written criteria can use a delegated spec approval.
  // Supply it at the same boundary as factory intake so both paths can link the brief.
  const tracker = { id: String(item.number), title: item.title, body: item.body, url: item.url }
  await grant(f, 'built', '--points', 'spec,result', '--hours', '1,2')
  const io = memoryIo(f.root, f.environment())
  const started = await startPlan([slug, '--from', SLUG, '--type', 'fix', item.title], io, {
    tracker,
  })
  expect(started).toBe(0)
  const advance = (...args: string[]) => f.invoke(['run', slug, ...args], evidence())
  let result = await advance()
  if (person) {
    expect(result.result.stop, JSON.stringify(result.result).slice(-470)).toMatchObject({
      reason: 'person',
      step: 'plan',
    })
    result = await advance('--reply', APPROVE)
    expect(result.result.stop, JSON.stringify(result.result).slice(-470)).toMatchObject({
      reason: 'person',
      step: 'build',
    })
    result = await advance('--reply', APPROVE_RESULT)
  }
  expect(result.result.endpoint, JSON.stringify(result.result).slice(-540)).toBe('built')
  const run = findRun(f.store, f.root, slug)
  if (!run) throw new Error('Change missing')
  const research = readRun(f.store, open.result.run)
  expect(research.filter((e) => e.type === 'discover.angle-read')).toHaveLength(2)
  expect(research.some((e) => e.type === 'discover.finished')).toBe(true)
  const events = readRun(f.store, run.id)
  expect(events[0]).toMatchObject({ type: 'plan.started', from: { run: open.result.run } })
  const rounds = events.flatMap((e) => (e.type === 'build.reviewed' ? [e.result] : []))
  expect(rounds.map((r) => (r.qa ? 'qa' : 'review'))).toEqual(['qa', 'review'])
  const types = events.map((e) => e.type)
  const approved = events.find((e) => e.type === 'plan.approved')
  expect(approved).toMatchObject(
    person ? { by: 'person', heard: 'yes' } : { policy: { point: 'spec', heard: 'policy' } },
  )
  const committed = events.find((e) => e.type === 'build.committed')
  expect(Boolean(committed && 'heard' in committed && committed.heard)).toBe(person)
  expect(types).toContain('plan.checked')
  expect(types).toContain('plan.reviewed')
  expect(types).toContain('build.started')
  expect(types).toContain('check.recorded')
  expect(types).toContain('build.reviewed')
  expect(types).toContain('build.committed')
  expect(run.planReviews?.reviews[0]).toMatchObject({ passed: true, scores: expect.any(Array) })
  expect(run.planReviews?.reviews[0]?.scores).toHaveLength(3)
  expect(run.gate?.qa?.reviews[0]?.passed).toBe(true)
  expect(run.gate?.reviews[0]?.scores).toHaveLength(4)
  expect(run.gate?.reviews[0]).toMatchObject({ tree: run.committedTree, passed: true })
  expect(run.gate?.qa?.reviews[0]?.tree).toEqual(run.committedTree)
  expect(run.commit).toBeTruthy()
})
