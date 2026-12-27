// Every command asks where its checkout starts, its branch and its origin, often several times. An
// ordinary checkout answers from the files Git documents, without starting a process. Anything
// unusual is left unanswered, and the caller asks Git itself.
import { existsSync, lstatSync, readFileSync, realpathSync, type Stats } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

interface Checkout {
  checkout: string
  main: string
  /** This checkout's own Git directory, where its index is. */
  directory: string
  /** The directory every worktree shares, with the branches and the config. */
  common: string
}

// Each of these changes where Git looks, or which files it uses once it has found them.
const REDIRECTS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_CEILING_DIRECTORIES',
  'GIT_DISCOVERY_ACROSS_FILESYSTEM',
]

const stat = (path: string): Stats | null => lstatSync(path, { throwIfNoEntry: false }) ?? null
const looksBare = (folder: string) =>
  existsSync(join(folder, 'HEAD')) &&
  existsSync(join(folder, 'objects')) &&
  existsSync(join(folder, 'refs'))

/**
 * The shared config can move the working tree, declare that there is none or keep branches in
 * another format. Any mention in the sections that can do so counts. Branch names in other
 * sections often contain these words.
 */
const plainConfig = (common: string) =>
  readFileSync(join(common, 'config'), 'utf8')
    .split(/^(?=\s*\[)/m)
    .filter((section) => /^\s*\[\s*(?:core|extensions)\b/i.test(section))
    .every(
      (section) => !/worktree|bare|refstorage/i.test(section.replace(/^\s*bare = false$/m, '')),
    )

/**
 * Where the checkout of a folder starts, without starting Git. Null means that it is not an
 * ordinary one, or that Git would refuse it, and never that there is no repository: ask Git then.
 */
export function knownCheckout(cwd: string): Checkout | null {
  if (REDIRECTS.some((name) => process.env[name] !== undefined)) return null
  try {
    // Git answers with the real path, in the letter case the disk has.
    const start = realpathSync.native(cwd)
    const device = stat(start)?.dev
    for (let folder = start; ; folder = dirname(folder)) {
      const found = stat(join(folder, '.git'))
      if (!found) {
        if (looksBare(folder) || dirname(folder) === folder) return null
        continue
      }
      const owner = stat(folder)
      // Git refuses another user's repository, and by default stops at a file system boundary.
      if (
        owner?.dev !== device ||
        [owner, found].some((entry) => entry?.uid !== process.getuid?.())
      )
        return null
      if (found.isDirectory()) {
        const directory = join(folder, '.git')
        return looksBare(directory) && plainConfig(directory)
          ? { checkout: folder, main: folder, directory, common: directory }
          : null
      }
      return found.isFile() ? linkedWorktree(folder) : null
    }
  } catch {
    return null
  }
}

/** A `.git` file also marks a submodule, which has no `commondir` and is left to Git. */
function linkedWorktree(checkout: string): Checkout | null {
  const pointer = /^gitdir: (\/[^\n]+)\n$/.exec(readFileSync(join(checkout, '.git'), 'utf8'))?.[1]
  if (!pointer) return null
  const directory = realpathSync.native(pointer)
  if (!existsSync(join(directory, 'HEAD'))) return null
  const common = realpathSync.native(
    resolve(directory, readFileSync(join(directory, 'commondir'), 'utf8').trim()),
  )
  return basename(common) === '.git' &&
    stat(common)?.uid === process.getuid?.() &&
    looksBare(common) &&
    plainConfig(common)
    ? { checkout, main: dirname(common), directory, common }
    : null
}

/** The text of a file inside the Git directory; null when there is none. */
function stored(folder: string, name: string): string | null {
  try {
    return readFileSync(join(folder, name), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const branchIn = (text: string | null, prefix: string) => {
  const name = text?.startsWith(`ref: ${prefix}`) ? text.slice(5 + prefix.length) : ''
  return /^[^\s]+\n$/.test(name) ? name.trimEnd() : undefined
}

/** Each lookup answers undefined when only Git can tell. */
const ask = <T>(cwd: string, read: (known: Checkout) => T | undefined): T | undefined => {
  const known = knownCheckout(cwd)
  if (!known) return undefined
  try {
    return read(known)
  } catch {
    return undefined
  }
}

/** The branch HEAD names. A detached HEAD is left to Git. */
export const knownBranch = (cwd: string): string | undefined =>
  ask(cwd, ({ directory }) => branchIn(stored(directory, 'HEAD'), 'refs/heads/'))

const commitIn = (text: string) =>
  /^(?!0+\n)([0-9a-f]{40}|[0-9a-f]{64})\n$/.exec(text)?.[1] ?? undefined

/** The commit a branch or HEAD points to, or null when there is none. */
export const knownCommit = (cwd: string, ref: string): string | null | undefined =>
  ask(cwd, ({ directory, common }) => {
    const head = ref === 'HEAD' ? stored(directory, 'HEAD') : null
    const branch = head === null ? undefined : branchIn(head, 'refs/heads/')
    if (head !== null && !branch) return commitIn(head)
    const name = branch ? `refs/heads/${branch}` : ref
    if (!/^refs\/(?:heads|remotes)(?:\/[\w@+-][\w@+.-]*)+$/.test(name)) return undefined
    const loose = stored(common, name)
    if (loose !== null) return commitIn(loose)
    const packed = stored(common, 'packed-refs') ?? ''
    const line = packed.split('\n').find((entry) => entry.endsWith(` ${name}`))
    return line === undefined ? null : commitIn(`${line.slice(0, -name.length - 1)}\n`)
  })

/**
 * The tree of a commit, named by its full id. A recent commit has a file of its own, which starts
 * with its tree. One in a pack is left to Git, and so is every commit where some are replaced.
 */
export const knownTree = (cwd: string, commit: string): string | undefined =>
  ask(cwd, ({ common }) => {
    const packed = stored(common, 'packed-refs') ?? ''
    if (
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit) ||
      existsSync(join(common, 'refs', 'replace')) ||
      packed.includes(' refs/replace/') ||
      existsSync(join(common, 'info', 'grafts'))
    )
      return undefined
    const file = join(common, 'objects', commit.slice(0, 2), commit.slice(2))
    const text = inflateSync(readFileSync(file)).toString('latin1')
    const tree = /^commit \d+\0tree ([0-9a-f]+)\n/.exec(text)?.[1]
    return tree?.length === commit.length ? tree : undefined
  })

/** The commit being merged into this checkout, or null when no merge is in progress. */
export const knownMerge = (cwd: string): string | null | undefined =>
  ask(cwd, ({ directory }) => {
    const text = stored(directory, 'MERGE_HEAD')
    return text === null ? null : commitIn(text)
  })

/** Origin's default branch, or main or master when origin does not say. */
export const knownDefaultBranch = (cwd: string): string | undefined =>
  ask(cwd, ({ common }) => {
    // Git never packs a symbolic ref, so a missing file means that origin's default is unknown.
    const origin = stored(common, 'refs/remotes/origin/HEAD')
    if (origin !== null) return branchIn(origin, 'refs/remotes/origin/')
    // A branch can be packed, so a missing main says nothing about whether master comes next.
    return /^[0-9a-f]{40,64}\n$/.test(stored(common, 'refs/heads/main') ?? '') ? 'main' : undefined
  })

/**
 * Origin's address as configured, before Git applies any rewrite to it. Null when the repository
 * names no origin: settings that a person keeps for every origin do not add one.
 */
export const knownOrigin = (cwd: string): string | null | undefined =>
  ask(cwd, ({ common }) => {
    // The repository's own value wins over the person's settings, but not over the environment's.
    const injected = Object.entries(process.env).some(
      ([name, value]) =>
        name === 'GIT_CONFIG_PARAMETERS' ||
        (name.startsWith('GIT_CONFIG_KEY_') && /^remote\./i.test(value ?? '')),
    )
    const config = stored(common, 'config') ?? ''
    if (injected || /^\s*\[\s*include/im.test(config)) return undefined
    const sections = config.split(/^(?=\s*\[)/m).filter((text) => /^\s*\[\s*remote\b/i.test(text))
    const origins = sections.filter((text) => !/^\[remote "(?!origin")[\w./-]+"\]\n/.test(text))
    if (!origins.length) return null
    const urls = origins[0]?.match(/^.*\burl\b.*$/gim) ?? []
    return origins.length === 1 &&
      origins[0]?.startsWith('[remote "origin"]\n') &&
      urls.length === 1
      ? /^\turl = ([\w@:/.~+%-]+)$/.exec(urls[0] ?? '')?.[1]
      : undefined
  })
