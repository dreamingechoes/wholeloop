// A held build that alters its own checks: its policy covers the result, and still leaves it to the person.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { git } from '../../src/shared/git.js'
import { fixture, idea } from './headless-fixture.js'
import { finds, minimum } from './held-fixture.js'
import { APPROVE, grant } from './recovery-fixture.js'
import { stateOf } from './review-fixture.js'

it('leaves the result to the person when the change alters its own checks', async () => {
  const f = await fixture()
  writeFileSync(join(f.root, 'verify.js'), "require('./titles.test.js')\n")
  const path = join(f.root, '.wholeloop', 'config.json')
  // The default asks for the result, and lets a policy give it.
  const { approvals: _approvals, ...config } = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(
    path,
    JSON.stringify({ ...config, checks: [{ name: 'test', command: 'node verify.js' }] }),
  )
  git(f.root, ['add', '-A'])
  git(f.root, ['commit', '-qm', 'test: check with a script'])
  git(f.root, ['push', '-q', 'origin', 'HEAD'])
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  await f.invoke(['run', slug, '--reply', APPROVE])
  await minimum(f)
  const points = ['--points', 'spec,result', '--attempts', '3', '--hours', '1']
  await grant(f, 'draft', ...points, '--review', 'angles')
  const env = {
    ...finds(true),
    WHOLELOOP_TEST_RUN_ALSO: JSON.stringify({ 'verify.js': 'require("./titles.test.js")\n' }),
  }
  const { result } = await f.invoke(['run', slug], env)
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'person' })
  expect(result.stop.message).toContain('verify.js: a check runs it (test)')
  expect(stateOf(f, slug).commit).toBeFalsy()
  await f.text(['policy', 'review', slug])
  const accepted = await f.invoke(['run', slug], env)
  expect(accepted.result.endpoint, JSON.stringify(accepted.result.stop)).toBe('draft')
})
