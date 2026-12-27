// Which repository and which checkout a command is about, or a refusal that says what to do.
import { CliError, EXIT } from './errors.js'
import { mainRoot, repoRoot } from './git.js'

/**
 * The main checkout of the repository, also from one of its worktrees, because the work is recorded
 * there. Refuses outside a repository.
 */
export function requireRoot(cwd: string): string {
  // Work is recorded against the repository, so from a build's worktree this is the main checkout.
  const root = mainRoot(cwd)
  if (!root)
    throw new CliError(
      'Not inside a git repository.',
      EXIT.refused,
      'ask the person which repository to work in.',
    )
  return root
}

/** Config and checks follow the files being built, even though runs share a repository identity. */
export function requireCheckout(cwd: string): string {
  return repoRoot(cwd) ?? requireRoot(cwd)
}
