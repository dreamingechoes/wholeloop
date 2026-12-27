// The person decides what a build cannot correct under its spec, in words or with another spec (#569).
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { specPath } from '../../src/workspace/paths.js'
import { commits, corrections, finds, held, more, rounds } from './held-fixture.js'
import { stateOf } from './review-fixture.js'

const WHY = 'The spec has to say whether a tab counts.'
async function stopped() {
  const { f, slug } = await held()
  await more(f)
  const WHOLELOOP_TEST_HELD = JSON.stringify([{ spec: { 1: WHY } }, { code: '// a tab too' }])
  const env = { ...finds(true), WHOLELOOP_TEST_HELD }
  const { result } = await f.invoke(['run', slug], env)
  expect(result.stop, JSON.stringify(result.stop)).toMatchObject({
    reason: 'person',
    step: 'build',
  })
  expect(result.stop.message).toContain(`A tab is not a space here. Why: ${WHY}`)
  expect(rounds(f)).toHaveLength(1)
  // Asking again without an answer spends nothing.
  expect((await f.invoke(['run', slug], env)).result.stop).toEqual(result.stop)
  return { f, slug, env }
}

it('goes on under the same spec with the words of the person', async () => {
  const { f, slug, env } = await stopped()
  const { specHash } = stateOf(f, slug)
  const { result } = await f.invoke(['run', slug, '--reply', 'A tab counts too.'], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(stateOf(f, slug).specHash).toBe(specHash)
  expect(rounds(f).map(({ passed }) => passed)).toEqual([false, true])
})

it('goes on with the spec that the person changed', async () => {
  const { f, slug, env } = await stopped()
  const file = specPath(f.root, slug)
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      '## Checks\n',
      '## Assumptions\n- A tab counts.\n\n## Checks\n',
    ),
  )
  expect((await f.invoke(['plan', 'check', slug])).code).toBe(0)
  const approved = await f.invoke(['plan', 'approve', slug])
  expect(approved.code, JSON.stringify(approved.result)).toBe(0)
  const { result } = await f.invoke(['run', slug], env)
  expect(result.endpoint, JSON.stringify(result.stop)).toBe('draft')
  expect(corrections(f)).toHaveLength(2)
  expect(commits(f)).toBe(1)
  expect(stateOf(f, slug).replanned).toBeUndefined()
})
