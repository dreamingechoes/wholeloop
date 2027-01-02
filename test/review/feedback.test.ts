// Exercise host feedback through the same fixture client and ordinary run controller.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { REVIEW_SLUG, reviewSmoke } from '../../measure/smoke/review.js'
import type { Step } from '../../measure/smoke/run.js'
import { readRun } from '../../src/state/store.js'
import { fixture } from '../factory/fixture.js'

it('runs the review smoke, then answers reviewer changes and stops for questions or limits', async () => {
  const f = fixture()
  const steps: Step[] = []
  const ancestry = (client: boolean) =>
    writeExecutable(
      join(f.log, '..', 'ps'),
      client ? '#!/bin/sh\nprintf "0 opencode\\n"\n' : '#!/bin/sh\nprintf "1 login\\n"\n',
    )
  // The smoke's scripted setup runs from a terminal. Its native repair runs with only the result grant.
  const native = {
    ...f,
    async command(args: string[]) {
      ancestry(true)
      try {
        return await f.command(args)
      } finally {
        ancestry(false)
      }
    },
  }
  await reviewSmoke(native, 'opencode', 'fixture/local', steps).catch((error) => {
    throw new Error(`${error.message}\n${JSON.stringify(steps)}`)
  })
  expect(steps.map(({ phase }) => phase)).toEqual(['reviewed', 'repaired'])
  const slug = REVIEW_SLUG
  const checked = f.status(slug)
  const file = f.env.WL_SMOKE_FEEDBACK
  if (!checked?.commit || !checked.pr || !file)
    throw new Error('Review smoke did not record its repaired draft.')
  const events = readRun(f.store, checked.id)
  const failed = events.find(
    (event) => event.type === 'pr.observed' && event.observation.ci === 'failed',
  )
  expect(failed).toMatchObject({
    type: 'pr.observed',
    observation: {
      ci: 'failed',
      checks: [
        expect.objectContaining({
          name: 'blank title',
          required: true,
          output: expect.stringContaining('AssertionError'),
        }),
      ],
    },
  })
  expect(checked).toMatchObject({
    history: [expect.any(Object), expect.any(Object)],
    prObservation: { ci: 'passed' },
  })
  expect(events).toContainEqual(
    expect.objectContaining({
      type: 'pr.followUp',
      feedback: expect.objectContaining({
        checks: [expect.objectContaining({ output: expect.stringContaining('AssertionError') })],
      }),
    }),
  )
  expect(failed?.type === 'pr.observed' && failed.observation.head).not.toBe(checked.commit)
  const grant = (points: string) =>
    f.scripted(
      'policy',
      'grant',
      '--without-walls',
      '--until',
      'draft',
      '--points',
      points,
      '--attempts',
      '3',
      '--runs',
      '3',
      '--tokens',
      '16000,32000',
      '--hours',
      '0.5,1',
      '--paths',
      'titles.js,titles.test.js',
    )
  // A later review finding alone is enough. Here only the person's terminal authorizes rework.
  await grant('spec')
  const inline = (id: number, body: string) => ({
    id,
    body,
    path: 'titles.js',
    line: 1,
    created_at: new Date().toISOString(),
    user: { login: 'reviewer' },
  })
  writeFileSync(
    file,
    JSON.stringify({
      blankTitle: true,
      reviewDecision: 'CHANGES_REQUESTED',
      reviews: [
        {
          id: 51,
          state: 'CHANGES_REQUESTED',
          body: '',
          submitted_at: new Date().toISOString(),
          user: { login: 'reviewer' },
        },
      ],
      inline: [
        {
          ...inline(101, 'Clarify the fallback in the implementation.'),
          pull_request_review_id: 51,
        },
      ],
    }),
  )
  const comments = JSON.parse((await f.command(['pr', slug, '--status', '--json'])).output)
  expect(comments.observation).toMatchObject({
    head: checked?.commit,
    ci: 'passed',
    comments: [expect.objectContaining({ id: 'inline:101', path: 'titles.js', line: 1 })],
  })
  ancestry(true)
  const unauthorized = JSON.parse((await f.command(['run', slug, '--json'])).output)
  expect(unauthorized.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining('needs authorization'),
  })
  ancestry(false)
  const answered = JSON.parse((await f.command(['run', slug, '--json'])).output)
  expect(answered.stop, JSON.stringify(answered)).toMatchObject({ reason: 'endpoint' })
  const current = f.status(slug)
  expect(current?.branch).toBe(checked.branch)
  expect(current?.history).toHaveLength(3)
  expect(current?.commit).not.toBe(checked?.commit)
  expect(f.git('log', '-1', '--format=%B', current?.branch ?? '')).toContain(
    'Follow-up for review comments: inline:101.',
  )
  expect(readRun(f.store, checked.id)).toContainEqual(
    expect.objectContaining({ type: 'build.committed', feedback: ['inline:101'] }),
  )
  const prompts = readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step":"build"'))
    .map((line) => JSON.parse(line).prompt as string)
  expect(prompts.at(-1)).toContain('Address the recorded host feedback')
  expect(prompts.at(-1)).toContain('The repository is checked out in the current directory')
  expect(prompts.at(-1)).not.toContain(f.project)
  writeFileSync(
    file,
    JSON.stringify({
      blankTitle: true,
      inline: [inline(102, 'Could the fallback be configurable?')],
    }),
  )
  const question = JSON.parse((await f.command(['run', slug, '--json'])).output)
  expect(question.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining('"Could the fallback be configurable?"'),
  })
  writeFileSync(
    file,
    JSON.stringify({
      blankTitle: true,
      comments: [
        {
          id: 'unplaced',
          body: 'Make the fallback clearer.',
          created_at: new Date().toISOString(),
          user: { login: 'reviewer' },
        },
      ],
    }),
  )
  const unplaced = JSON.parse((await f.command(['run', slug, '--json'])).output)
  expect(unplaced.stop).toMatchObject({
    reason: 'person',
    message: expect.stringContaining('"Make the fallback clearer."'),
  })
  writeFileSync(
    file,
    JSON.stringify({ blankTitle: true, inline: [inline(103, 'Make another change.')] }),
  )
  const limited = JSON.parse((await f.command(['run', slug, '--json'])).output)
  expect(limited.stop).toMatchObject({
    reason: 'limit',
    message: expect.stringContaining('3 attempts'),
  })
  expect(f.status(slug)?.commit).toBe(current?.commit)
  expect(existsSync(`${f.env.WL_SMOKE_PR}.review-comments`)).toBe(false)
})
