// What the repository needs after a merge before the next change can start (#99). wl release
// only reports it: switching, pulling and deleting branches stay the person's to do.

export interface RepositoryState {
  /** The branch checked out now, or null when HEAD is detached. */
  current: string | null
  /** The build's branch, which the pull request merged. */
  branch: string
  /** The default branch the next change starts from. */
  base: string
  /** Commits origin's default branch has that the local one lacks, or null when unknown. */
  behind: number | null
  /** Whether the merged branch is still on origin, or null when origin could not be asked. */
  remoteBranch: boolean | null
}

/** The lines wl release prints before its next step, each command on its own line. */
export function repositoryLines(state: RepositoryState, merged: string): string[] {
  const { current, branch, base, behind, remoteBranch } = state
  const switching = current !== base
  const pulling = (behind ?? 0) > 0
  const lines: string[] = []
  if (current === branch)
    lines.push(`The project is still on ${branch}, merged as ${merged.slice(0, 7)}.`)
  else if (pulling)
    lines.push(
      `${base} is ${behind === 1 ? '1 commit' : `${behind} commits`} behind origin/${base}.`,
    )
  if (current === branch || pulling)
    lines.push(
      `To start the next change from ${base}:`,
      ...(switching ? [`  git switch ${base}`] : []),
      ...(pulling || current === branch ? ['  git pull --ff-only'] : []),
    )
  if (remoteBranch)
    lines.push(
      'The merged branch is still on origin. To remove it:',
      `  git push origin --delete ${branch}`,
    )
  return lines
}
