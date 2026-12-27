// A failed environment in the trial must unwind before the attempt is recorded.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { gitWorktrees } from '../../src/shared/git.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import {
  addSpecTest,
  failing,
  fixed,
  prepareApprovedBuild,
  SLUG,
  spec,
  tests,
} from './build-fixture.js'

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

it('tells the wrapper which command is the setup, and that any other is not', async () => {
  const log = join(tempDir(), 'purposes')
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      setup: 'mkdir -p deps',
      format: 'true formatter',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
      bindings: {
        'run.project': {
          channel: 'command',
          source: `echo "$WHOLELOOP_PURPOSE: $WHOLELOOP_COMMAND" >> ${log}; cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"`,
        },
      },
    }),
    'titles.js': failing,
    'titles.test.js': tests(),
    '.gitignore': 'deps/\n',
  })
  const store = tempDir()
  const io = () =>
    memoryIo(repo, {
      ...isolatedClientEnv(),
      WHOLELOOP_HOME: store,
      WHOLELOOP_WORKSPACE: 'repository',
    })
  await run(['plan', 'start', SLUG, 'Collapse spaces in titles'], io())
  writeFileSync(
    specPath(repo, SLUG),
    spec.replace(
      '\n\n## Out',
      '\n- [ ] The module is there — checked by command "test -f titles.js"\n\n## Out',
    ),
  )
  expect(await run(['plan', 'approve', SLUG], io())).toBe(0)
  expect(await run(['build', 'start', SLUG], io())).toBe(0)
  const work = join(repo, '.wholeloop/worktrees', SLUG)
  writeFileSync(join(work, 'titles.js'), fixed)
  addSpecTest(work)
  const checked = io()
  expect(await run(['check', '--for', SLUG], checked), checked.stderr.join('\n')).toBe(0)
  const seen = readFileSync(log, 'utf8').trim().split('\n')
  expect([...new Set(seen)].sort()).toEqual([
    'command: node titles.test.js',
    'command: test -f titles.js',
    'command: true formatter',
    'setup: mkdir -p deps',
  ])
  // The worktree of the build and the one of the trial are prepared, and each runs the tests.
  expect(seen.filter((line) => line.startsWith('setup'))).toHaveLength(2)
})
