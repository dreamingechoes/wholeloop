// A trial reads git objects and runs the check in its own detached checkout. Neither working
// directory nor index of the build or the person's checkout is used for applying the test patch.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Check, readConfig, setupCommand } from '../check/config.js'
import { type CheckOutcome, type RunOptions, runChecks } from '../check/run.js'
import {
  ProjectEnvironmentError,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { untilCleaned } from '../shared/interrupt.js'
import { program } from '../shared/program.js'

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
 * Runs `use` in a detached checkout of the base with the build's changed test files applied and
 * the base's own setup done. The checkout is removed afterwards, whatever happened.
 */
export async function onBase<T>(
  root: string,
  base: string,
  tree: string,
  files: string[],
  options: RunOptions,
  use: (checkout: string, env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T | { reason: string }> {
  const project = options.project ?? projectRunner(options.cwd, options.env)
  return untilCleaned(async () => {
    const folder = mkdtempSync(join(tmpdir(), 'wl-sensitivity-'))
    const checkout = join(folder, 'base')
    const env = { ...independentEnv(options.env), PWD: checkout, INIT_CWD: checkout }
    const gitEnv = independentEnv(process.env)
    const worktree = (args: string[]) =>
      execFileSync(program('git'), ['-c', 'core.hooksPath=/dev/null', 'worktree', ...args], {
        cwd: root,
        env: gitEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    let added = false
    try {
      worktree(['add', '--quiet', '--detach', checkout, base])
      added = true
      if (files.length) {
        // Literal pathspecs are needed even for files whose names contain glob characters.
        const patch = execFileSync(
          program('git'),
          [
            '--literal-pathspecs',
            'diff',
            '--binary',
            '--no-ext-diff',
            '--no-renames',
            base,
            tree,
            '--',
            ...files,
          ],
          {
            cwd: root,
            env: gitEnv,
            maxBuffer: 64 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        )
        execFileSync(program('git'), ['apply', '--index', '--binary', '-'], {
          cwd: checkout,
          env: gitEnv,
          input: patch,
          stdio: ['pipe', 'pipe', 'pipe'],
        })
      }
      // Install only what the base declares. Linking dependencies or ignored files from the build
      // would let the trial depend on the very change it is meant to remove.
      const setup = setupCommand(readConfig(checkout), checkout)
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
          return { reason: `base setup did not pass: ${setup.command}` }
      }
      return await use(checkout, env)
    } catch (error) {
      if (error instanceof ProjectEnvironmentError) throw error
      return {
        reason: `the base trial could not run: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
      }
    } finally {
      if (added) worktree(['remove', '--force', checkout])
      rmSync(folder, { recursive: true, force: true })
    }
  })
}

export async function trialOnBase(
  root: string,
  base: string,
  tree: string,
  files: string[],
  check: Check,
  options: RunOptions,
): Promise<TrialResult> {
  const project = options.project ?? projectRunner(options.cwd, options.env)
  return onBase(root, base, tree, files, options, async (checkout, env): Promise<TrialResult> => {
    const report = await runChecks([check], { ...options, cwd: checkout, env, project })
    const outcome = report.checks[0]
    return outcome ? { outcome } : { reason: 'the base check did not run' }
  })
}
