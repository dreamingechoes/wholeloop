// Where a merge that the policy decided is, in the words of status, the report and the page.
import type { RunState } from '../state/run-state.js'

type Merge = NonNullable<RunState['policyMerge']>

const AFTER = {
  passed: 'and its pipeline passed',
  absent: 'with no pipeline after it',
} as const

/** Where that merge is, or null when there is nothing to say. */
export function mergeWords(merge: Merge | undefined): string | null {
  if (!merge) return null
  const { commit, branch, pipeline, revert, broke, over } = merge
  if (!commit)
    return merge.refused ? null : `waits for its merge into ${branch}, asked by the policy`
  const said = `merged into ${branch} by the policy as ${commit.slice(0, 7)}`
  if (!pipeline) return `${said}, waits for its pipeline`
  if (pipeline !== 'failed') return `${said}, ${AFTER[pipeline]}`
  const back = revert?.commit
    ? `, taken back as ${revert.commit.slice(0, 7)}`
    : revert
      ? `, ${revert.url} takes it back`
      : broke
        ? ', not taken back'
        : ', as the commit before'
  return `${said}, and its pipeline failed${back}${over === 'person' ? '. You said that the factory goes on' : ''}`
}
