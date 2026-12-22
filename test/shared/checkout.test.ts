// The quick lookup may decline, but whenever it answers it must say exactly what Git says.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  knownBranch,
  knownCheckout,
  knownDefaultBranch,
  knownOrigin,
} from '../../src/shared/checkout.js'
import {
  configuredOrigin,
  currentBranch,
  defaultBranch,
  indexFile,
  repositoryRoots,
} from '../../src/shared/git.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

const git = (cwd: string, ...args: string[]) => run(cwd, 'git', args)
const asked = (cwd: string) => {
  try {
    const [checkout, index] = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-path', 'index'],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).split('\n')
    return { checkout, index }
  } catch {
    return null
  }
}
const folder = (root: string, ...path: string[]) => {
  const made = join(root, ...path)
  mkdirSync(made, { recursive: true })
  return made
}
const leavesToGit = (cwd: string) => {
  expect(knownCheckout(cwd)).toBeNull()
  expect(repositoryRoots(cwd)?.checkout ?? null).toBe(asked(cwd)?.checkout ?? null)
}
const linked = () => {
  const work = join(tempDir(), 'linked')
  git(tempRepo(), 'worktree', 'add', '--quiet', '-b', 'change', work)
  return work
}

afterEach(() => {
  delete process.env.GIT_DIR
  delete process.env.GIT_CONFIG_PARAMETERS
})

it.each<[string, () => string]>([
  ['a checkout', () => tempRepo()],
  ['a folder inside it', () => folder(tempRepo(), 'src', 'deep')],
  [
    'a link to it',
    () => {
      const link = join(tempDir(), 'link')
      symlinkSync(tempRepo(), link)
      return link
    },
  ],
  ['a linked worktree', linked],
  ['a folder inside a linked worktree', () => folder(linked(), 'src')],
  [
    'a checkout whose branch names mention worktrees',
    () => {
      const repo = tempRepo()
      git(repo, 'config', 'branch.bare-worktree.remote', 'origin')
      return repo
    },
  ],
  [
    'a repository inside another',
    () => {
      const inner = folder(tempRepo(), 'vendor')
      git(inner, 'init', '--quiet')
      return inner
    },
  ],
])('reads %s without Git', (_name, prepare) => {
  const cwd = prepare()
  const known = knownCheckout(cwd)
  expect(known).not.toBeNull()
  expect({ checkout: known?.checkout, index: join(known?.directory ?? '', 'index') }).toEqual(
    asked(cwd),
  )
  expect(indexFile(known?.checkout ?? '')).toBe(asked(cwd)?.index)
})

it.each<[string, () => string]>([
  ['a folder outside any repository', () => tempDir()],
  ['the Git directory itself', () => join(tempRepo(), '.git')],
  [
    'a bare repository',
    () => {
      const bare = tempDir()
      git(bare, 'init', '--quiet', '--bare')
      return bare
    },
  ],
  [
    'a configured working tree',
    () => {
      const repo = tempRepo()
      git(repo, 'config', 'core.worktree', tempDir())
      return repo
    },
  ],
  [
    'worktree settings kept apart',
    () => {
      const repo = tempRepo()
      git(repo, 'config', 'extensions.worktreeConfig', 'true')
      return repo
    },
  ],
  [
    'a repository declared bare',
    () => {
      const repo = tempRepo()
      git(repo, 'config', 'core.bare', 'true')
      return repo
    },
  ],
  [
    'a damaged inner repository',
    () => {
      const inner = folder(tempRepo(), 'vendor')
      mkdirSync(join(inner, '.git'))
      return inner
    },
  ],
  [
    'a separate Git directory',
    () => {
      const repo = tempDir()
      git(repo, 'init', '--quiet', '--separate-git-dir', join(tempDir(), 'store'))
      return repo
    },
  ],
  [
    'a submodule',
    () => {
      const repo = tempRepo()
      git(
        repo,
        '-c',
        'protocol.file.allow=always',
        'submodule',
        'add',
        '--quiet',
        tempRepo(),
        'lib',
      )
      return join(repo, 'lib')
    },
  ],
  [
    'a worktree whose record was removed',
    () => {
      const work = linked()
      rmSync(realpathSync(git(work, 'rev-parse', '--absolute-git-dir')), { recursive: true })
      return work
    },
  ],
  [
    'a redirected environment',
    () => {
      process.env.GIT_DIR = join(tempRepo(), '.git')
      return tempRepo()
    },
  ],
])('leaves %s to Git', (_name, prepare) => leavesToGit(prepare()))

it('leaves branches kept in another format to Git', ({ skip }) => {
  const repo = tempDir()
  const made = spawnSync('git', ['init', '--quiet', '--ref-format=reftable'], {
    cwd: repo,
    encoding: 'utf8',
  })
  // Git can create this format since 2.45. An older one cannot meet such a repository either.
  if (/unknown option/.test(made.stderr)) skip('This Git does not know the reftable format.')
  expect(made.status, made.stderr).toBe(0)
  leavesToGit(repo)
})

it('declines a checkout it cannot read', () => {
  const repo = tempRepo()
  writeFileSync(join(repo, '.git', 'config'), '[core]\n\tbare\n')
  expect(knownCheckout(repo)).toBeNull()
  expect(knownCheckout(join(repo, 'missing'))).toBeNull()
})

const ADDRESS = 'git@example.invalid:team/fixture.git'
const withOrigin = (...config: string[][]) => {
  const repo = tempRepo()
  git(repo, 'remote', 'add', 'origin', ADDRESS)
  for (const setting of config) git(repo, 'config', ...setting)
  return repo
}

it.each<[string, () => string]>([
  ['a new branch', () => linked()],
  [
    'a branch with folders in its name',
    () => {
      const repo = tempRepo()
      git(repo, 'switch', '--quiet', '-c', 'fix/31-tidy-titles')
      return repo
    },
  ],
])('names %s as Git does', (_name, prepare) => {
  const cwd = prepare()
  expect(knownBranch(cwd)).toBe(git(cwd, 'symbolic-ref', '--short', 'HEAD'))
  expect(currentBranch(cwd)).toBe(knownBranch(cwd))
})

it('leaves a detached HEAD to Git', () => {
  const repo = tempRepo()
  git(repo, 'switch', '--quiet', '--detach')
  expect(knownBranch(repo)).toBeUndefined()
  expect(currentBranch(repo)).toBeNull()
})

it('prefers the default branch origin declares, then main, then whatever Git finds', () => {
  const repo = withOrigin()
  expect(knownDefaultBranch(repo)).toBe('main')
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop')
  expect(knownDefaultBranch(repo)).toBe('develop')
  expect(defaultBranch(repo)).toBe('develop')
  git(repo, 'symbolic-ref', '--delete', 'refs/remotes/origin/HEAD')
  git(repo, 'pack-refs', '--all')
  expect(knownDefaultBranch(repo)).toBeUndefined()
  expect(defaultBranch(repo)).toBe('main')
  git(repo, 'branch', '--move', 'master')
  expect(defaultBranch(repo)).toBe('master')
})

it.each<[string, () => string]>([
  ['an ordinary origin', () => withOrigin()],
  ['an origin beside another remote', () => withOrigin(['remote.fork.url', '/tmp/fork'])],
  ['an origin that Git rewrites', () => withOrigin(['url./tmp/mirror.insteadOf', ADDRESS])],
])('reads %s as configured', (_name, prepare) => {
  const cwd = prepare()
  expect(knownOrigin(cwd)).toBe(ADDRESS)
  expect(git(cwd, 'config', '--get', 'remote.origin.url')).toBe(ADDRESS)
})

it.each<[string, () => string, string]>([
  ['no origin', () => tempRepo(), ''],
  [
    'several addresses',
    () => withOrigin(['--add', 'remote.origin.url', '/tmp/second']),
    '/tmp/second',
  ],
  ['an included file', () => withOrigin(['include.path', '/tmp/missing']), ADDRESS],
  [
    'an address that needs quotes',
    () => withOrigin(['remote.origin.url', '/tmp/a;b # c']),
    '/tmp/a;b # c',
  ],
  [
    'a value given for one command',
    () => {
      process.env.GIT_CONFIG_PARAMETERS = "'remote.origin.url=/tmp/once'"
      return withOrigin()
    },
    '/tmp/once',
  ],
])('leaves %s to Git', (_name, prepare, address) => {
  const cwd = prepare()
  expect(knownOrigin(cwd)).toBeUndefined()
  expect(configuredOrigin(cwd)).toBe(address)
})
