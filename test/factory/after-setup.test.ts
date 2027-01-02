// Answering "alone" is enough (#627): a task goes from the queue to its draft with nobody there and with
// no other setting. Only wl setup prepares this repository.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { QUEUE } from '../../measure/smoke/factory.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { tempDir } from '../helpers/temp.js'
import { fixture, isolatePath } from './fixture.js'

it('takes a task to its draft after answering that wl works alone', async () => {
  const f = fixture()
  isolatePath(f)
  // Answering installs the skills, and those of the person who runs the tests are not touched.
  f.env.HOME = tempDir()
  f.env.WL_SMOKE_TASKS = join(f.project, '..', 'issues.json')
  writeFileSync(f.env.WL_SMOKE_TASKS, JSON.stringify([QUEUE[0]]))
  const { code, questions } = JSON.parse((await f.command(['setup', '--json'])).output)
  expect(questions.map(({ name }: { name: string }) => name)).toContain('work')
  await f.scripted(
    ...[
      'setup',
      '--apply',
      code,
      'work=alone',
      'alone.walls=none',
      'client=opencode',
      'tasks=github-issues',
    ],
  )
  const { code: ended, output } = await f.command(['factory', '--json'])
  expect(ended, output).toBe(0)
  const [first] = listRuns(f.store, { repo: f.project })
  const run = findRun(f.store, f.project, first?.slug ?? '')
  expect(run?.pr, JSON.stringify(run?.headless?.stop)).toBeTruthy()
  const pull = JSON.parse(
    readFileSync(`${f.env.WL_SMOKE_PR}.items/${run?.pr?.number}.json`, 'utf8'),
  )
  expect(pull.isDraft).toBe(true)
  const events = readRun(f.store, run?.id ?? '')
  const types = events.map(({ type }) => type)
  expect(events.find(({ type }) => type === 'plan.approved')).toMatchObject({
    policy: expect.anything(),
  })
  // Nobody read the result, so every angle did before its commit, with the minimum of the answer.
  const reviewed = events.find((event) => event.type === 'build.reviewed')
  expect(reviewed, types.join(' ')).toMatchObject({ result: { passed: true } })
  expect(types.indexOf('build.reviewed')).toBeLessThan(types.indexOf('build.committed'))
  expect(run?.gate?.minimum).toBe(8)
  expect(events.some(({ type }) => type === 'headless.replied')).toBe(false)
})
