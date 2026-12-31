// Starting and finishing a brief may happen in different sessions.
import { expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { fixture } from '../run/headless-fixture.js'
import { brief, finish, QUESTION, SESSION, SLUG, standing } from './angles-fixture.js'

it('keeps the standing questions of the flow that opened a brief', async () => {
  const f = await fixture()
  await f.invoke(['config', 'set', 'flow', 'full', '--user'])
  standing(
    f,
    'access',
    '---\nname: access\nabout: Permissions\nsource: repository\n---\nWho can see it?\n',
  )
  const start = await f.invoke(['discover', 'start', SLUG, QUESTION], SESSION)
  expect(start.result.angles.standing).toContainEqual(expect.objectContaining({ angle: 'access' }))
  await f.invoke(['config', 'set', 'flow', 'light', '--user'])
  expect(findRun(f.store, f.root, SLUG)?.flow).toBe('full')
  const result = await finish(f, brief(['It is trimmed. Source: https://example.com/limits']))
  expect(result.code, JSON.stringify(result.result)).toBe(0)
  expect(result.brief).toContain('Who can see it?')
})
