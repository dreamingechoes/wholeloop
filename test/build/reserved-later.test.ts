// Reserved checks answer for the files that leave the build, and those change after the first commit too (#682).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SLUG } from '../helpers/flow.js'
import { run as sh, tempDir } from '../helpers/temp.js'
import { reservedPlan, SOLUTIONS, THREE } from './reserved-fixture.js'

const COMMIT = ['build', 'commit', SLUG, '--message', 'fix: collapse spaces in titles']

it('run again after an answer on the pull request, and after the default branch came in', async () => {
  const f = await reservedPlan()
  await f.reserve()
  await f.approve()
  const turn = (args: string[]) => f.wl(args, { own: false, cwd: f.worktree })
  await f.wl(['build', 'start', SLUG], { own: false })
  f.solve(SOLUTIONS.right)
  expect((await f.check()).code).toBe(0)
  expect((await turn(COMMIT)).code).toBe(0)
  expect((await turn(['pr', SLUG])).code).toBe(0)

  // The correction of what the reviewer asked for breaks one of them.
  expect((await turn(['build', 'start', SLUG])).code).toBe(0)
  f.solve(SOLUTIONS.pairs)
  expect((await f.check()).out).toContain(`Reserved checks: 1 of 2 failed.\n  ✗ ${THREE}`)
  expect((await turn(COMMIT)).code).toBe(3)
  f.solve(`${SOLUTIONS.right}// as asked\n`)
  expect((await f.check()).code).toBe(0)
  expect((await turn(['build', 'commit', SLUG, '--message', 'fix: say why'])).code).toBe(0)
  expect((await turn(['pr', SLUG])).code).toBe(0)

  // What another person merged changes how the same code behaves.
  const clone = join(tempDir('wl-clone-'), 'clone')
  sh(tempDir(), 'git', ['clone', '--quiet', '--branch', 'main', f.remote, clone])
  writeFileSync(join(clone, 'titles.js'), 'module.exports = (value) => value.trim() // theirs\n')
  sh(clone, 'git', ['commit', '--quiet', '-am', 'change titles'])
  sh(clone, 'git', ['push', '--quiet', 'origin', 'main'])
  expect((await turn(['build', 'start', SLUG, '--update'])).code).toBe(0)
  f.solve(SOLUTIONS.first)
  expect((await f.check()).out).toContain('Reserved checks: 2 of 2 failed.')
  f.solve(SOLUTIONS.right)
  expect((await f.check()).out).toContain('Reserved checks: 2 passed.')
  expect((await turn(['build', 'commit', SLUG, '--message', 'chore: merge main'])).code).toBe(0)
  expect(f.state()?.lastCheck?.reserved).toMatchObject({ count: 2, failed: [] })
})
