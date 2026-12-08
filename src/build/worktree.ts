// A build's own checkout (#156, #157): a git worktree inside the repository, so the person's
// checkout keeps its branch and its uncommitted changes while the build runs, and two builds can
// run at once. wl creates it; removing it is the person's, through a command wl release prints.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { type Config, setupCommand, worktreeLinks } from '../check/config.js'
import { CliError, EXIT } from '../cli/errors.js'
import { git } from '../shared/git.js'
import { runCommand } from '../shared/process.js'

export const WORKTREES_DIR = join('.wholeloop', 'worktrees')
const WORK_LINK = join('.wholeloop', 'work')

/** Where a build's worktree lives, relative to the repository root. */
export const worktreePath = (slug: string) => join(WORKTREES_DIR, slug)

/**
 * The worktree for a build, created when missing: on a new branch from `base`, or on the existing
 * branch when a follow-up comes back after the worktree was removed. Returns its absolute path.
 */
export function openWorktree(
  root: string,
  slug: string,
  branch: string,
  base: string | null,
): string {
  const dir = join(root, worktreePath(slug))
  if (existsSync(dir)) return dir
  // Like the work folder, the worktrees folder ignores itself, so the person's git status never
  // shows a build's checkout.
  const parent = join(root, WORKTREES_DIR)
  mkdirSync(parent, { recursive: true })
  if (!existsSync(join(parent, '.gitignore'))) writeFileSync(join(parent, '.gitignore'), '*\n')
  git(root, ['worktree', 'add', '--quiet', ...(base ? ['-b', branch, dir, base] : [dir, branch])])
  linkWorkFolder(root, dir)
  return dir
}

/**
 * Criteria and kept checks name scripts as `.wholeloop/work/<slug>/...`, relative to where they
 * run, and the work folder is never committed. The worktree gets a link to the person's work
 * folder, kept out of every commit through the repository's own exclude file, which git reads in
 * every worktree. Copying it would leave two folders to drift apart.
 */
function linkWorkFolder(root: string, dir: string): void {
  const target = join(root, WORK_LINK)
  mkdirSync(target, { recursive: true })
  mkdirSync(join(dir, '.wholeloop'), { recursive: true })
  if (!existsSync(join(dir, WORK_LINK))) symlinkSync(target, join(dir, WORK_LINK), 'dir')
  const exclude = resolve(root, git(root, ['rev-parse', '--git-path', 'info/exclude']))
  const line = `/${WORK_LINK.split('\\').join('/')}`
  const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  if (!current.split('\n').includes(line)) {
    mkdirSync(join(exclude, '..'), { recursive: true })
    appendFileSync(
      exclude,
      `${current && !current.endsWith('\n') ? '\n' : ''}# wholeloop: the work folder linked into build worktrees\n${line}\n`,
    )
  }
}

export interface Prepared {
  setup: { command: string; source: string; seconds: number } | null
  linked: string[]
  /** Listed paths left out, each with the reason. */
  skipped: string[]
}

/**
 * Gives a new worktree what the checks need but git does not track (#158): the listed ignored
 * files, linked and never copied, so secrets stay in one file, then the setup command. A failing
 * setup refuses the build with its output, for the person to declare the right command.
 */
export async function prepareWorktree(
  root: string,
  dir: string,
  config: Config | null,
  env: NodeJS.ProcessEnv,
): Promise<Prepared> {
  const linked: string[] = []
  const skipped: string[] = []
  for (const path of worktreeLinks(config)) {
    if (!existsSync(join(root, path))) skipped.push(`${path} (not in your checkout)`)
    // A path git does not ignore would be committed with the build.
    else if (!ignored(root, path)) skipped.push(`${path} (git does not ignore it)`)
    else if (existsSync(join(dir, path))) skipped.push(`${path} (already there)`)
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      symlinkSync(join(root, path), join(dir, path))
      linked.push(path)
    }
  }
  const setup = setupCommand(config, (file) => existsSync(join(dir, file)))
  if (!setup) return { setup: null, linked, skipped }
  const result = await runCommand(setup.command, { cwd: dir, env, timeoutMs: SETUP_TIMEOUT_MS })
  if (result.exitCode !== 0 || result.timedOut)
    throw new CliError(
      [
        `Setup failed in the build's worktree: ${setup.command} ${result.timedOut ? 'timed out' : `exited with ${result.exitCode}`}.`,
        result.output.trimEnd().split('\n').slice(-20).join('\n'),
      ]
        .filter(Boolean)
        .join('\n'),
      EXIT.refused,
      'ask the person for the command that installs what the checks need, then run wl config set setup "<command>", or wl config set setup none.',
    )
  return {
    setup: { ...setup, seconds: Math.round(result.durationMs / 1000) },
    linked,
    skipped,
  }
}

const SETUP_TIMEOUT_MS = 15 * 60 * 1000

function ignored(root: string, path: string): boolean {
  try {
    git(root, ['check-ignore', '--quiet', path])
    return true
  } catch {
    return false
  }
}
