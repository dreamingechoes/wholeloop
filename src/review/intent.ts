// What a review reads as the purpose of a change. The approved spec says it best, then the pull request
// with its linked items, and only then the messages of the commits.
import { git } from '../shared/git.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { pullIntent, type reviewTarget } from './target.js'

/** What the change is for, and where that was read. */
export function intentOf(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  target: string,
  resolved: ReturnType<typeof reviewTarget>,
): { intent: string; text: string } {
  const run = listRuns(store, { repo: root }).find(
    (run) => run.specHash && (resolved.url ? run.pr?.url === resolved.url : run.branch === target),
  )
  const spec = run ? readRunFile(store, run.id, 'spec.md') : null
  if (spec) return { intent: `Approved spec for ${run?.slug} as intent.`, text: spec }
  if (resolved.pull) return pullIntent(root, env, resolved.pull)
  return {
    intent: 'Branch commit descriptions as intent.',
    text: git(root, ['log', '--format=%B', `${resolved.base}..${resolved.head}`]),
  }
}
