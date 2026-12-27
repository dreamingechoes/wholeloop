// The settings that a build brings with it, in a commit apart from the change.
import { type Check, CONFIG_PATH, type Config, readConfig } from '../check/config.js'
import { git } from '../shared/git.js'
import { runCommitHooks } from './hooks.js'
import { settingsCommitMessage } from './settings-commit.js'
import { workingTree } from './tree.js'

/** The repository's config, or null when it is missing or unreadable; detection reports why. */
export function configOrNull(root: string): Config | null {
  try {
    return readConfig(root)
  } catch {
    return null
  }
}

/**
 * The commit of a changed config, after the repository's commit hooks accepted it. Its message
 * names what changed against the config at HEAD (#247).
 */
export function prepareConfigCommit(
  root: string,
  checks: Check[],
  slug: string,
  env: NodeJS.ProcessEnv,
) {
  const tree = workingTree(root)
  let before: Record<string, unknown> | null = null
  try {
    before = JSON.parse(git(root, ['show', `HEAD:${CONFIG_PATH}`]))
  } catch {
    // Not committed yet, or not readable at HEAD: the commit declares the checks.
  }
  const message = settingsCommitMessage(before, readConfig(root) ?? {}, checks)
  const hooked = runCommitHooks(
    root,
    tree,
    message,
    {
      retry: `wl build start ${slug}`,
      message: `ask the person to make the commit-msg hook accept this message, or to commit ${CONFIG_PATH} themselves.`,
    },
    env,
  )
  return { tree, message: hooked.message }
}
