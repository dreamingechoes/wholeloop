// A failed environment in the trial must unwind before the attempt is recorded.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { gitWorktrees } from '../../src/shared/git.js'
import { readRun } from '../../src/state/store.js'
import { addSpecTest, fixed, prepareApprovedBuild, SLUG } from './build-fixture.js'

it('refuses an unavailable wrapper during the base trial without spending an attempt', async () => {
  const f = await prepareApprovedBuild({ trial: true })
  expect(await run(['build', 'start', SLUG], f.io())).toBe(0)
  // The chosen wrapper exists only in the build. The detached trial still uses it.
  const wrapper = join(f.repo, 'project-wrapper')
  writeFileSync(
    wrapper,
    `#!/bin/sh
case "$WHOLELOOP_WORKTREE" in
  *wl-sensitivity-*) printf '%s\\n' 'fixture host offline' > "$WHOLELOOP_WRAPPER_ERROR"; exit 1 ;;
esac
cd "$WHOLELOOP_WORKTREE" || exit 1
exec sh -c "$WHOLELOOP_COMMAND"
`,
    { mode: 0o755 },
  )
  expect(
    await run(['config', 'bind', 'run.project', 'command', './project-wrapper', '--user'], f.io()),
  ).toBe(0)
  writeFileSync(join(f.repo, 'titles.js'), fixed)
  addSpecTest(f.repo)
  const worktrees = gitWorktrees(f.repo)
  const io = f.io()
  expect(await run(['check', '--for', SLUG, '--json'], io)).toBe(3)
  const result = JSON.parse(io.stdout.join(''))
  expect(result.message).toContain('fixture host offline')
  expect(result.next).toContain('run.project environment')
  expect(f.state()?.attempts).toBe(0)
  expect(f.state()?.lastCheck).toBeNull()
  expect(readRun(f.store, f.state()?.id ?? '').some(({ type }) => type === 'check.recorded')).toBe(
    false,
  )
  expect(gitWorktrees(f.repo)).toEqual(worktrees)
  // The same pending attempt succeeds after the person restores the environment.
  writeFileSync(
    wrapper,
    '#!/bin/sh\ncd "$WHOLELOOP_WORKTREE" || exit 1\nexec sh -c "$WHOLELOOP_COMMAND"\n',
    { mode: 0o755 },
  )
  expect(await run(['check', '--for', SLUG], f.io())).toBe(0)
  expect(f.state()?.attempts).toBe(1)
})
