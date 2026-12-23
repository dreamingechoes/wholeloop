// Real temporary directories and git repositories for tests, cleaned up after each test file.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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

// The initial commit is immutable across cases. Copy the full repository from a seed so
// fixtures still own their refs, checkout and index even when their starting files match.
const repoSeeds = new Map<string, string>()

/** A git repository on branch main with one commit containing the given files. */
export function tempRepo(files: Record<string, string> = { 'README.md': '# fixture\n' }): string {
  const dir = tempDir('wl-repo-')
  const key = JSON.stringify(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  const shared = process.env.WL_TEST_REPO_SEEDS
  const seed = shared
    ? join(shared, createHash('sha256').update(key).digest('hex'))
    : repoSeeds.get(key)
  if (seed && existsSync(seed)) {
    cpSync(seed, dir, { recursive: true, verbatimSymlinks: true })
    return dir
  }
  run(dir, 'git', ['init', '--quiet', '--template=', '--initial-branch=main'])
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), content)
  }
  run(dir, 'git', ['add', '-A'])
  run(dir, 'git', ['commit', '--quiet', '-m', 'initial'])
  if (shared && seed) {
    publishSeed(seed, (candidate) =>
      cpSync(dir, candidate, { recursive: true, verbatimSymlinks: true }),
    )
  } else {
    const backup = tempDir('wl-seed-')
    cpSync(dir, backup, { recursive: true, verbatimSymlinks: true })
    repoSeeds.set(key, backup)
  }
  return dir
}

/** Publish only a complete fixture. A concurrent worker can win the same immutable seed. */
export function publishSeed(seed: string, prepare: (candidate: string) => void): void {
  const candidate = mkdtempSync(join(dirname(seed), 'pending-'))
  try {
    prepare(candidate)
    try {
      renameSync(candidate, seed)
    } catch (error) {
      if (!existsSync(seed)) throw error
    }
  } finally {
    rmSync(candidate, { recursive: true, force: true })
  }
}

/** Restore a fixture's checkout and records at the same paths before each serial case. */
export function repeatFixture<T>(prepare: () => Promise<T>, directories: (fixture: T) => string[]) {
  let seed: { fixture: T; paths: string[]; backup: string } | undefined
  return async () => {
    if (!seed) {
      const fixture = await prepare()
      const paths = directories(fixture)
      const backup = tempDir()
      for (const [index, path] of paths.entries())
        cpSync(path, join(backup, String(index)), { recursive: true, verbatimSymlinks: true })
      seed = { fixture, paths, backup }
    } else {
      // Records and local remotes contain absolute paths. Restoring whole directories also
      // clears refs, files and logs left behind by a case.
      for (const [index, path] of seed.paths.entries()) {
        rmSync(path, { recursive: true, force: true })
        cpSync(join(seed.backup, String(index)), path, { recursive: true, verbatimSymlinks: true })
      }
    }
    return seed.fixture
  }
}

/**
 * A build runs its new tests a second time without the change, in a worktree with a setup of its own.
 * test/build/sensitivity.test.ts is about that trial. The smoke cases and one factory case keep it, so
 * it also runs inside a whole flow. Anywhere else it would only cost a dozen processes for each check.
 */
export const WITHOUT_TRIAL = { 'test-sensitivity': 'off' }

/**
 * A repository config that builds on the person's checkout, as before worktrees (#157). Tests of
 * the build itself use it, so they keep checking that flow; worktree builds have their own tests.
 */
export const IN_CHECKOUT = {
  '.wholeloop/config.json': `${JSON.stringify({ worktrees: 'off', ...WITHOUT_TRIAL })}\n`,
}
