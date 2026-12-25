// Real temporary directories and git repositories for tests, cleaned up after each test file.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const created: string[] = []
let preparing = 0

/** Called after each file. What repeatFixture prepared stays, because the next file may use it. */
export function removeTemporary(): void {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true })
}

/** For what more than one file uses. The whole run ends by removing the folder that holds it. */
export const lastingDir = (prefix = 'wl-test-'): string =>
  realpathSync(mkdtempSync(join(tmpdir(), prefix)))

export function tempDir(prefix?: string): string {
  const dir = lastingDir(prefix)
  if (!preparing) created.push(dir)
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
  const shared = process.env.WHOLELOOP_TEST_REPO_SEEDS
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

/** What a folder held. A write moves the ctime of its file, also when it keeps the size and date. */
type Inventory = Map<string, string>
function inventory(folder: string, found: Inventory = new Map(), path = ''): Inventory {
  for (const entry of readdirSync(join(folder, path), { withFileTypes: true })) {
    const name = join(path, entry.name)
    const { ino, ctimeNs, mode, size } = lstatSync(join(folder, name), { bigint: true })
    // The ctime of a directory moves with its entries, which are listed by themselves.
    found.set(name, entry.isDirectory() ? `directory ${mode}` : `${ino} ${ctimeNs} ${mode} ${size}`)
    if (entry.isDirectory()) inventory(folder, found, name)
  }
  return found
}

/** Puts back what a case changed, and nothing else: most files are Git objects that it only reads. */
function restore(backup: string, folder: string, kept: Inventory): Inventory {
  mkdirSync(folder, { recursive: true })
  const now = inventory(folder)
  // Parents come first, so removing one also removes what is under it.
  for (const [name, state] of now)
    if (kept.get(name) !== state) rmSync(join(folder, name), { recursive: true, force: true })
  for (const [name, state] of kept) {
    const [from, to] = [join(backup, name), join(folder, name)]
    if (now.get(name) === state && lstatSync(to, { throwIfNoEntry: false })) continue
    // One entry at a time: a folder is listed before what it holds.
    const entry = lstatSync(from)
    if (entry.isDirectory()) mkdirSync(to, { mode: entry.mode })
    else if (entry.isSymbolicLink()) symlinkSync(readlinkSync(from), to)
    else copyFileSync(from, to)
  }
  return inventory(folder)
}

/** Restore a fixture's checkout and records at the same paths before each serial case. */
export function repeatFixture<T>(prepare: () => Promise<T>, directories: (fixture: T) => string[]) {
  let seed: { fixture: T; folders: { path: string; copy: string; kept: Inventory }[] } | undefined
  return async () => {
    if (!seed) {
      preparing += 1
      try {
        const fixture = await prepare()
        const backup = tempDir()
        const folders = directories(fixture).map((path, index) => {
          const copy = join(backup, String(index))
          cpSync(path, copy, { recursive: true, verbatimSymlinks: true })
          return { path, copy, kept: inventory(path) }
        })
        seed = { fixture, folders }
      } finally {
        preparing -= 1
      }
    } else {
      // Records and local remotes contain absolute paths, so the folders keep theirs. Refs, files
      // and logs left behind by a case are removed.
      for (const folder of seed.folders)
        folder.kept = restore(folder.copy, folder.path, folder.kept)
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
