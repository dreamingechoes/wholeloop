// The repository's own commit hooks, run the way git commit runs them (#51). wl commits with git
// commit-tree so that the commit holds exactly the tree that passed the checks, and commit-tree
// runs no hooks: without this, a project's pre-commit and commit-msg rules would be skipped.

import { spawnSync } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CliError, EXIT } from '../shared/errors.js'
import { git, indexFile } from '../shared/git.js'
import { checkNames, checkVariables, withCheckNames } from '../shared/variables.js'
import { workingTree } from './tree.js'

export type HookName = 'pre-commit' | 'commit-msg'

/** What to tell the agent when a hook stops the commit. */
export interface HookSteps {
  /** The command that checks the changed tree again, or retries the commit after a fix. */
  retry: string
  /** The next step when commit-msg rejects the message. */
  message: string
}

/** Where git looks for hooks, honouring core.hooksPath. */
export function hooksFolder(root: string): string {
  return resolve(root, git(root, ['rev-parse', '--git-path', 'hooks']))
}

/** The hook git would run; null when it is missing or not executable. */
export function findHook(root: string, name: HookName, folder = hooksFolder(root)): string | null {
  const path = join(folder, name)
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile() ? path : null
  } catch {
    return null
  }
}

/**
 * Runs pre-commit and commit-msg for a commit of `tree`, which must be the current working tree,
 * and returns the message to commit with the hooks that ran. The tree is staged first, because
 * hooks such as lint-staged act on the staged files. A failing hook refuses the commit, and so
 * does a pre-commit that changes any file: what is committed must stay the tree that passed the
 * checks, so a formatted file goes back through them. The hook's own changes are kept.
 */
export function runCommitHooks(
  root: string,
  tree: string,
  message: string,
  steps: HookSteps,
  env: NodeJS.ProcessEnv,
  stagedTree = tree,
): { message: string; hooks: HookName[] } {
  const hooks: HookName[] = []
  // Git reads core.hooksPath once for a commit too.
  const folder = hooksFolder(root)
  const preCommit = findHook(root, 'pre-commit', folder)
  if (preCommit) {
    if (stagedTree === tree) git(root, ['add', '--all'])
    else git(root, ['read-tree', stagedTree])
    const ran = runHook(root, preCommit, [], env)
    const changed = changedPaths(root, tree, stagedTree)
    if (ran.status !== 0 || changed.length) {
      // Unstage, so the index is not left half-way through a commit that never happened.
      git(root, ['reset', '--quiet'])
      if (ran.status !== 0)
        throw new CliError(
          withOutput('The pre-commit hook failed, so nothing was committed.', ran.output),
          EXIT.refused,
          `fix what the hook reports, then run ${steps.retry}`,
        )
      throw new CliError(
        `The pre-commit hook changed ${changed.join(', ')}, so nothing was committed.`,
        EXIT.refused,
        steps.retry,
      )
    }
    hooks.push('pre-commit')
  }
  const commitMsg = findHook(root, 'commit-msg', folder)
  if (commitMsg) {
    // The file git itself would pass, so a hook that looks for it by name still finds it.
    const file = resolve(root, git(root, ['rev-parse', '--git-path', 'COMMIT_EDITMSG']))
    writeFileSync(file, message)
    const ran = runHook(root, commitMsg, [file], env)
    if (ran.status !== 0) {
      if (preCommit) git(root, ['reset', '--quiet'])
      throw new CliError(
        withOutput(
          'The commit-msg hook rejected the message, so nothing was committed.',
          ran.output,
        ),
        EXIT.refused,
        steps.message,
      )
    }
    // A hook may rewrite the message, for example to add a trailer; git commits what it leaves.
    message = `${readFileSync(file, 'utf8').trimEnd()}\n`
    hooks.push('commit-msg')
  }
  return { message, hooks }
}

function runHook(
  root: string,
  path: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): { status: number; output: string } {
  const index = indexFile(root)
  const result = spawnSync(path, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
    // git commit names the index for its hooks; some, like lint-staged, read it.
    env: {
      ...checkVariables(withCheckNames(process.env, checkNames(env))),
      GIT_INDEX_FILE: index,
    },
  })
  if (result.error) return { status: 1, output: result.error.message }
  return { status: result.status ?? 1, output: `${result.stdout}${result.stderr}` }
}

/** Paths a hook changed, in the working tree or in what it staged, relative to `tree`. */
function changedPaths(root: string, tree: string, stagedTree: string): string[] {
  const paths = new Set<string>()
  for (const [before, after] of [
    [tree, workingTree(root)],
    [stagedTree, git(root, ['write-tree'])],
  ] as const) {
    if (after === before) continue
    const diff = git(root, ['diff', '--name-only', '--no-renames', before, after])
    for (const path of diff.split('\n')) if (path) paths.add(path)
  }
  return [...paths]
}

/** A refusal with the end of the hook's output, which is where tools put the reason. */
function withOutput(problem: string, output: string): string {
  const lines = output.trim().split('\n').filter(Boolean)
  if (!lines.length) return problem
  const shown = lines.slice(-20)
  return [problem, ...(lines.length > shown.length ? ['…'] : []), ...shown].join('\n')
}
