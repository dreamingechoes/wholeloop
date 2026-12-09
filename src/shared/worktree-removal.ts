// Git refuses a plain removal of a dirty worktree. Every caller shows what the force flag
// would discard so the person can decide whether to run the command (#187).
import { shellWord } from './shell.js'

export const worktreeRemoval = (path: string, uncommitted: readonly string[]) =>
  `git worktree remove${uncommitted.length ? ' --force' : ''} ${shellWord(path)}`

export function worktreeDiscardNotice(paths: readonly string[]): string[] {
  if (!paths.length) return []
  const more = paths.length - 5
  return [
    `The worktree holds ${paths.length} uncommitted ${paths.length === 1 ? 'file' : 'files'}, which removing it discards: ${paths.slice(0, 5).join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
  ]
}
