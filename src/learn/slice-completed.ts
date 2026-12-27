// A slice of an initiative is not measured alone. Its learn step only closes it, because the numbers
// belong to the whole.
import { skillInvoker } from '../agent/skill.js'
import type { loadRun } from '../build/context.js'
import { chainOn } from '../check/chosen.js'
import { hostFor } from '../hosts/index.js'
import { EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'

/**
 * Close a slice that is measured with its whole initiative, and say where that goes on. Doing it
 * twice records it once.
 */
export function completeSlice(
  { root, store, run }: ReturnType<typeof loadRun>,
  owner: RunState,
  io: Io,
  json: boolean,
) {
  if (run.phase !== 'learned')
    appendEvent(store, run.id, root, {
      type: 'learn.slice-completed',
      initiative: owner.slug,
    })
  const follow = skillInvoker(io.env, root)('wl-rollout', owner.slug)
  if (json)
    printJson(io, 'wholeloop/learn@1', {
      host: hostFor(root, io.env, run.pr?.url).id,
      run: run.id,
      slug: run.slug,
      success: [],
      decision: null,
      note: null,
      sliceCompleted: owner.slug,
      follow,
    })
  else
    io.out(
      [
        `Completed ${run.slug}. The learn decision belongs to ${owner.slug} after rollout.`,
        `Next: ${follow.command}${chainOn(root) ? ', in this turn.' : ''}`,
      ].join('\n'),
    )
  return EXIT.ok
}
