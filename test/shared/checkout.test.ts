// The quick lookup may decline, but whenever it answers it must say exactly what Git says.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  knownBranch,
  knownCheckout,
  knownCommit,
  knownDefaultBranch,
  knownMerge,
  knownOrigin,
  knownTree,
} from '../../src/shared/checkout.js'
import {
  commitsBehind,
  configuredOrigin,
  currentBranch,
  defaultBranch,
  excludeFile,
  hasOrigin,
  indexFile,
  mergeHead,
  remoteUrl,
  repositoryRoots,
  revision,
  treeOf,
  validBranchName,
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

const verified = (cwd: string, ref: string) =>
  spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], {
    cwd,
    encoding: 'utf8',
  }).stdout.trim() || null
const commit = (repo: string) =>
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'chore: another commit')

it.each<[string, string, () => string]>([
  ['HEAD on a branch', 'HEAD', () => tempRepo()],
  ['HEAD in a linked worktree', 'HEAD', () => linked()],
  ['a branch of the main checkout, from a worktree', 'refs/heads/main', () => linked()],
  [
    'a detached HEAD',
    'HEAD',
    () => {
      const repo = tempRepo()
      git(repo, 'switch', '--quiet', '--detach')
      commit(repo)
      return repo
    },
  ],
  [
    'HEAD before the first commit',
    'HEAD',
    () => {
      const repo = tempDir()
      git(repo, 'init', '--quiet')
      return repo
    },
  ],
  ['a branch that does not exist', 'refs/heads/missing', () => tempRepo()],
  [
    'a packed branch',
    'refs/heads/fix/31-titles',
    () => {
      const repo = tempRepo()
      git(repo, 'branch', 'fix/31-titles')
      git(repo, 'pack-refs', '--all')
      return repo
    },
  ],
  [
    'a branch that moved after it was packed',
    'refs/heads/main',
    () => {
      const repo = tempRepo()
      git(repo, 'pack-refs', '--all')
      commit(repo)
      return repo
    },
  ],
  [
    'a branch whose name ends like a packed one',
    'refs/heads/titles',
    () => {
      const repo = tempRepo()
      git(repo, 'branch', 'fix/titles')
      git(repo, 'pack-refs', '--all')
      return repo
    },
  ],
  [
    "origin's copy of a branch",
    'refs/remotes/origin/main',
    () => {
      const repo = tempRepo()
      git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      return repo
    },
  ],
])('resolves %s as Git does', (_name, ref, prepare) => {
  const cwd = prepare()
  const known = knownCommit(cwd, ref)
  expect(known).not.toBeUndefined()
  expect(known).toBe(verified(cwd, ref))
})

it.each<[string, string, () => string]>([
  ['a short name', 'main', () => tempRepo()],
  ['the tree of a commit', 'HEAD^{tree}', () => tempRepo()],
  ['a path out of the branches', 'refs/heads/../../HEAD', () => tempRepo()],
  [
    'a folder of branches',
    'refs/heads/fix',
    () => {
      const repo = tempRepo()
      git(repo, 'branch', 'fix/titles')
      return repo
    },
  ],
  [
    'a branch that names another',
    'refs/heads/alias',
    () => {
      const repo = tempRepo()
      git(repo, 'symbolic-ref', 'refs/heads/alias', 'refs/heads/main')
      return repo
    },
  ],
  [
    'a damaged branch',
    'refs/heads/broken',
    () => {
      const repo = tempRepo()
      writeFileSync(join(repo, '.git/refs/heads/broken'), 'not a commit\n')
      return repo
    },
  ],
])('leaves %s to Git', (_name, ref, prepare) => {
  const cwd = prepare()
  expect(knownCommit(cwd, ref)).toBeUndefined()
  expect(revision(cwd, ref)).toBe(verified(cwd, ref))
})

it.each<[string, () => string]>([
  ['the first commit', () => tempRepo()],
  ['a commit in a linked worktree', linked],
  [
    'a commit with parents',
    () => {
      const repo = tempRepo()
      writeFileSync(join(repo, 'notes.txt'), 'another tree\n')
      git(repo, 'add', 'notes.txt')
      commit(repo)
      return repo
    },
  ],
])('reads the tree of %s as Git does', (_name, prepare) => {
  const cwd = prepare()
  const head = git(cwd, 'rev-parse', 'HEAD')
  const tree = git(cwd, 'rev-parse', 'HEAD^{tree}')
  expect(knownTree(cwd, head)).toBe(tree)
  expect(treeOf(cwd, head)).toBe(tree)
  expect(revision(cwd, `${head}^{tree}`)).toBe(tree)
})

const replaced = (repo: string) => {
  const head = git(repo, 'rev-parse', 'HEAD')
  writeFileSync(join(repo, 'notes.txt'), 'another tree\n')
  git(repo, 'add', 'notes.txt')
  commit(repo)
  git(repo, 'replace', head, 'HEAD')
  git(repo, 'reset', '--quiet', '--hard', head)
}
it.each<[string, (repo: string) => unknown]>([
  ['in a pack', (repo) => git(repo, 'gc', '--quiet')],
  ['where a commit is replaced', replaced],
  [
    'where a commit is replaced and the record of it is packed',
    (repo) => {
      replaced(repo)
      git(repo, 'pack-refs', '--all')
      rmSync(join(repo, '.git/refs/replace'), { recursive: true, force: true })
    },
  ],
])('leaves the tree of a commit %s to Git', (_name, change) => {
  const repo = tempRepo()
  const head = git(repo, 'rev-parse', 'HEAD')
  change(repo)
  expect(knownTree(repo, head)).toBeUndefined()
  expect(treeOf(repo, head)).toBe(git(repo, 'rev-parse', `${head}^{tree}`))
})

it('leaves an object that is no commit, or is not here, to Git', () => {
  const repo = tempRepo()
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}')
  const missing = 'a'.repeat(40)
  for (const id of [tree, missing, 'HEAD', tree.slice(0, 8)])
    expect(knownTree(repo, id)).toBeUndefined()
  expect(revision(repo, `${missing}^{tree}`)).toBeNull()
  expect(() => treeOf(repo, missing)).toThrow()
})

it.each([
  'fix',
  'fix/31-trim-titles',
  'a/b/c-1',
  'fix/',
  '-fix',
  'fix//titles',
  'fix.lock',
  'fix/titles.lock',
  'Fix_Titles',
  'two words',
  'fix..titles',
  '@',
  'HEAD',
  '',
])('judges the branch name "%s" as Git does', (name) => {
  const repo = tempRepo()
  const said = spawnSync('git', ['check-ref-format', '--branch', name], {
    cwd: repo,
    encoding: 'utf8',
  })
  expect(validBranchName(repo, name)).toBe(said.status === 0 ? said.stdout.trim() : null)
})

it.each([
  ['a checkout', () => tempRepo()],
  ['a linked worktree', linked],
])('finds the exclude file of %s as Git does', (_name, prepare) => {
  const cwd = prepare()
  expect(excludeFile(cwd)).toBe(
    git(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'),
  )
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

it.each<[string, () => string]>([
  ['no remote', () => tempRepo()],
  [
    'another remote only',
    () => {
      const repo = tempRepo()
      git(repo, 'remote', 'add', 'fork', ADDRESS)
      return repo
    },
  ],
])('finds no origin in a repository with %s', (_name, prepare) => {
  const cwd = prepare()
  expect(knownOrigin(cwd)).toBeNull()
  expect(configuredOrigin(cwd)).toBe('')
  expect(remoteUrl(cwd)).toBeNull()
  expect(hasOrigin(cwd)).toBe(false)
})

it.each<[string, () => string, string]>([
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

it('knows a merge in progress, in the checkout that has it', () => {
  const work = linked()
  const repo = knownCheckout(work)?.main ?? ''
  commit(repo)
  expect(mergeHead(work)).toBeNull()
  git(work, 'merge', '--quiet', '--no-ff', '--no-commit', 'main')
  expect(knownMerge(work)).toBe(verified(work, 'MERGE_HEAD'))
  expect(mergeHead(work)).toBe(git(repo, 'rev-parse', 'main'))
  expect(mergeHead(repo)).toBeNull()
  // More than one commit is being merged, so only Git says which one it names.
  const heads = join(knownCheckout(work)?.directory ?? '', 'MERGE_HEAD')
  writeFileSync(heads, readFileSync(heads, 'utf8').repeat(2))
  expect(knownMerge(work)).toBeUndefined()
  expect(mergeHead(work)).toBe(verified(work, 'MERGE_HEAD'))
})

it('counts the commits origin is ahead, also when there is nothing to count', () => {
  const repo = tempRepo()
  expect(commitsBehind(repo, 'main')).toBeNull()
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  expect(commitsBehind(repo, 'main')).toBe(0)
  commit(repo)
  expect(commitsBehind(repo, 'main')).toBe(0)
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(repo, 'reset', '--quiet', '--hard', 'HEAD~1')
  expect(commitsBehind(repo, 'main')).toBe(1)
  expect(commitsBehind(repo, 'missing')).toBeNull()
})
