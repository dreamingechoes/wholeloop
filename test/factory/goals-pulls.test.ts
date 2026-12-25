// The attempts for a goal whose pull requests a person merges or closes (#606).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { GOAL } from '../goal/fixture.js'
import { goalFactory } from './goals-fixture.js'

it('waits for each pull request, goes on after it and learns why one was closed', async () => {
  const f = await goalFactory({ numbers: '300,250,190' })
  await f.grant('--until', 'draft', '--goals', `${GOAL}=3`)
  await f.pass()
  expect(f.attempts()).toHaveLength(1)
  expect(await f.scripted('policy', 'show')).toContain(
    `Goal ${GOAL}: 1 of 3 attempts started in seven days. page-weight: 412 KB. The goal is at most 200. 1 of 5 attempts, until 2030-01-01. The next one waits for ${f.attempts()[0]?.slug}.`,
  )
  await f.pass()
  expect(f.attempts()).toHaveLength(1)

  const comment = { id: 1, body: 'The old browsers need that.', user: { login: 'reviewer' } }
  f.host({ comments: [{ ...comment, created_at: new Date().toISOString() }] })
  await f.pass()
  f.settle('CLOSED')
  await f.pass()
  const [closed, second] = f.attempts()
  expect(closed).toMatchObject({ phase: 'closed' })
  expect(readFileSync(join(second?.worktree ?? '', 'page-weight'), 'utf8')).toBe('250 KB\n')
  expect(await f.scripted('goal', GOAL)).toContain(
    'closed without merging: The old browsers need that.',
  )
  // The next attempt reads it before it plans, so it does not repeat the same idea.
  const brief = join(second?.worktree ?? '', '.wholeloop/work', second?.slug ?? '', 'attempt.md')
  expect(readFileSync(brief, 'utf8')).toContain('The old browsers need that.')

  f.settle('MERGED')
  await f.pass()
  expect(f.attempts()).toHaveLength(3)
  f.settle('MERGED')
  await f.pass()
  expect(f.goal()).toMatchObject({ phase: 'ended', ended: { reason: 'met' } })
  expect(f.sent().at(-1)?.WHOLELOOP_NOTIFY_TEXT).toContain(
    `Goal ${GOAL}: Met. page-weight: 190 KB, from 412.`,
  )
  await f.pass()
  expect(f.attempts()).toHaveLength(3)
}, 60_000)
