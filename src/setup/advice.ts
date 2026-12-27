// What to do about a check that failed on the main branch (#637). A check that passes in the checkout of
// the person only says that a new worktree lacks something when that checkout holds what was tried.
import { commitsBehind, currentBranch, headCommit, isClean } from '../shared/git.js'
import type { Trial } from './trial.js'

const AGAIN = 'then wl setup --try'

/** What to look at first, from what is different between this checkout and what was tried. */
export function checkAdvice(root: string, trial: Trial): string {
  const { base, commit } = trial
  // Every build starts from the local branch, so what origin has does not reach one yet.
  const behind = commitsBehind(root, base)
  if (behind)
    return `${base} is ${behind} ${behind === 1 ? 'commit' : 'commits'} behind origin/${base} here, and every build starts from it: update ${base} with git pull while it is checked out, ${AGAIN}`
  const fix = `fix ${base} first, because every build starts from it`
  if (headCommit(root) !== commit) {
    const branch = currentBranch(root)
    const here = branch && branch !== base ? `on ${branch}` : 'at another commit'
    return `your checkout is ${here}, so a check that passes there does not say that ${base} works. Run it with ${base} checked out. If it fails, ${fix}, ${AGAIN}`
  }
  if (!isClean(root))
    return `your checkout has changes without a commit, which were not tried, so the check can pass there because of them. Run it without them. If it fails, ${fix}, ${AGAIN}`
  const elsewhere = trial.checks.some(({ location }) => location)
    ? ', or the environment of run.project lacks something that the check needs, such as a network'
    : ''
  return `run the check in your checkout. If it fails there too, ${fix}. If it passes, a new worktree lacks something that Git ignores${elsewhere}`
}
