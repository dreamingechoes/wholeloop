// Real temporary directories and git repositories for tests, cleaned up after each test file.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll } from 'vitest'

const created: string[] = []
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true })
})

export function tempDir(prefix = 'wl-test-'): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  created.push(dir)
  return dir
}

const gitEnv = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
}

export function run(cwd: string, command: string, args: string[]): string {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...gitEnv },
  }).trim()
}

/** A git repository on branch main with one commit containing the given files. */
export function tempRepo(files: Record<string, string> = { 'README.md': '# fixture\n' }): string {
  const dir = tempDir('wl-repo-')
  run(dir, 'git', ['init', '--quiet', '--initial-branch=main'])
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), content)
  }
  run(dir, 'git', ['add', '-A'])
  run(dir, 'git', ['commit', '--quiet', '-m', 'initial'])
  return dir
}

/**
 * A repository config that builds on the person's checkout, as before worktrees (#157). Tests of
 * the build itself use it, so they keep checking that flow; worktree builds have their own tests.
 */
export const IN_CHECKOUT = { '.wholeloop/config.json': `${JSON.stringify({ worktrees: 'off' })}\n` }
