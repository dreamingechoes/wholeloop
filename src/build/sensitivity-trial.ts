// A trial reads git objects and runs the check in its own detached checkout. Neither working
// directory nor index of the build or the person's checkout is used for applying the test patch.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setupCommand } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { type CheckOutcome, type RunOptions, runChecks } from '../check/run.js'
import {
  ProjectEnvironmentError,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { worktreeOnDisk } from '../shared/git.js'
import { untilCleaned } from '../shared/interrupt.js'
import { program } from '../shared/program.js'

/** Every file that is different between the two trees. The caller keeps the ones that are tests. */
export function changedTestFiles(root: string, base: string, tree: string): string[] {
  return execFileSync(program('git'), ['diff', '--name-only', '--no-renames', '-z', base, tree], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean)
}

/** A name without a runner-reported path can only be attributed to an unambiguous file. */
export function filesNamingTest(root: string, tree: string, tests: readonly string[]): string[] {
  try {
    return execFileSync(
      program('git'),
      [
        'grep',
        '--fixed-strings',
        '--files-with-matches',
        '-z',
        ...tests.flatMap((test) => ['-e', test]),
        tree,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
      .split('\0')
      .filter(Boolean)
      .map((path) => path.slice(tree.length + 1))
  } catch (error) {
    if ((error as { status?: number }).status === 1) return []
    throw error
  }
}

/**
 * A file as a tree has it, without touching any checkout. It throws when the tree does not have it.
 */
export const fileAt = (root: string, tree: string, path: string) =>
  execFileSync(program('git'), ['show', `${tree}:${path}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

export type TrialResult = { outcome: CheckOutcome } | { reason: string }

// Git subprocesses must resolve their own checkout even when the caller supplied a Git index or
// directory. Keep configuration overrides, which the repository may need for its checks.
function independentEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean = { ...env }
  for (const name of [
    'GIT_DIR',
    'GIT_COMMON_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_IMPLICIT_WORK_TREE',
    'GIT_PREFIX',
  ])
    delete clean[name]
  return clean
}

/**
 * Runs `use` in a detached checkout of a commit, once `fill` has put its files there and their own setup
 * is done. The checkout is removed afterwards, whatever happened. `named` is what its problems call it.
 */
export async function inCopy<T>(
  root: string,
  commit: string,
  named: string,
  fill: (git: (args: string[], input?: Buffer) => Buffer) => void,
  options: RunOptions,
  use: (checkout: string, env: NodeJS.ProcessEnv) => Promise<T>,
  mode: 'worktree' | 'independent' | 'reader' = 'worktree',
): Promise<T | { reason: string }> {
  const project = options.project ?? projectRunner(options.cwd, options.env)
  return untilCleaned(async () => {
    const folder = mkdtempSync(join(tmpdir(), 'wl-sensitivity-'))
    const checkout = join(folder, named)
    const env: NodeJS.ProcessEnv = {
      ...independentEnv(options.env),
      PWD: checkout,
      INIT_CWD: checkout,
    }
    if (mode === 'independent' && !project.source) {
      // Setup and checks need the same tool versions and user configuration as in the build.
      // Only scratch files and nested wl invocations belong to the demonstration.
      env.WHOLELOOP_HOME = join(folder, 'store')
      env.TMPDIR = folder
    }
    const gitEnv = independentEnv(process.env)
    if (mode !== 'worktree') {
      // Do not invoke user filters or hooks on the proposed files.
      gitEnv.GIT_CONFIG_NOSYSTEM = '1'
      gitEnv.GIT_CONFIG_GLOBAL = '/dev/null'
      gitEnv.GIT_CONFIG_COUNT = '0'
      delete gitEnv.GIT_CONFIG_PARAMETERS
    }
    const git = (cwd: string, args: string[], input?: Buffer) =>
      execFileSync(program('git'), args, {
        cwd,
        env: gitEnv,
        maxBuffer: 64 * 1024 * 1024,
        ...(input ? { input } : {}),
        stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      })
    const worktree = (args: string[]) =>
      git(root, ['-c', 'core.hooksPath=/dev/null', 'worktree', ...args])
    let added = false
    try {
      if (mode === 'worktree') {
        worktree(['add', '--quiet', '--detach', checkout, commit])
        worktreeOnDisk(checkout)
        added = true
      } else {
        // A linked worktree points back at the builder and exposes its other branches and messages.
        // Transfer one pinned revision without a remote, an alternates file or a shared index.
        const clean = ['-c', 'core.hooksPath=/dev/null']
        git(folder, [...clean, 'init', '-q', checkout])
        const pinned = git(root, ['rev-parse', '--verify', `${commit}^{tree}`])
          .toString()
          .trim()
        // Only the tree travels. Even a shallow fetch exposes the last message and its author.
        const objects = git(
          root,
          ['pack-objects', '--stdout', '--revs'],
          Buffer.from(`${pinned}\n`),
        )
        git(checkout, [...clean, 'index-pack', '--stdin'], objects)
        const cleanHead = git(checkout, [
          ...clean,
          '-c',
          'user.name=Reader',
          '-c',
          'user.email=reader@invalid',
          'commit-tree',
          pinned,
          '-m',
          'Checked change',
        ])
          .toString()
          .trim()
        git(checkout, [...clean, 'checkout', '--quiet', '--detach', cleanHead])
      }
      fill((args, input) => git(checkout, args, input))
      // Install only what these files declare. Linking dependencies or ignored files from the build
      // would let a trial depend on the very change it is meant to remove.
      const setup = mode === 'reader' ? null : setupCommand(readConfig(checkout), checkout)
      if (setup) {
        const prepared = await runProjectCommand(
          setup.command,
          {
            cwd: checkout,
            env,
            timeoutMs: options.timeoutMs,
          },
          project,
          'setup',
        )
        if (prepared.exitCode !== 0 || prepared.timedOut)
          return { reason: `${named} setup did not pass: ${setup.command}` }
      }
      return await use(checkout, env)
    } catch (error) {
      if (error instanceof ProjectEnvironmentError) throw error
      return {
        reason: `the ${named} trial could not run: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
      }
    } finally {
      if (added) worktree(['remove', '--force', checkout])
      rmSync(folder, { recursive: true, force: true })
    }
  })
}

/** The base with the build's changed test files applied. */
export const onBase = <T>(
  root: string,
  base: string,
  tree: string,
  files: string[],
  options: RunOptions,
  use: (checkout: string, env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T | { reason: string }> =>
  inCopy(
    root,
    base,
    'base',
    (git) => {
      if (!files.length) return
      // Literal pathspecs are needed even for files whose names contain glob characters.
      const patch = git([
        ...['--literal-pathspecs', 'diff', '--binary', '--no-ext-diff', '--no-renames'],
        ...[base, tree, '--', ...files],
      ])
      git(['apply', '--index', '--binary', '-'], patch)
    },
    options,
    use,
  )

/** A cold build can say nothing for a while. */
const SILENCE_MS = 3 * 60_000

/**
 * How long a check can print nothing on the code of before. There a test can wait for what only the change
 * brings, as with a server that starts when it is imported, and whoever builds would wait the whole timeout.
 */
export const silenceOnBase = ({ durationMs }: Pick<CheckOutcome, 'durationMs'>) =>
  Math.max(SILENCE_MS, 5 * durationMs)

/**
 * Run one check on the code of before with the tests of now. A test that passes there does not need
 * the change.
 */
export async function trialOnBase(
  root: string,
  base: string,
  tree: string,
  files: string[],
  check: CheckOutcome,
  options: RunOptions,
): Promise<TrialResult> {
  const project = options.project ?? projectRunner(options.cwd, options.env)
  return onBase(root, base, tree, files, options, async (checkout, env): Promise<TrialResult> => {
    const silenceMs = silenceOnBase(check)
    const report = await runChecks([check], { ...options, cwd: checkout, env, project, silenceMs })
    const outcome = report.checks[0]
    return outcome ? { outcome } : { reason: 'the base check did not run' }
  })
}
