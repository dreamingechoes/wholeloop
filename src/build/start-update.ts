// wl build start --update brings the base into a build, to check and commit again.
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { appendEvent } from '../state/store.js'
import { configOrNull } from './config-commit.js'
import type { RunContext } from './context.js'
import { prepareBuildSetup } from './setup.js'
import { mergeBase } from './update.js'
import { buildingIn } from './worktree.js'

/** wl build start --update (#247): the base merged into the build, to check and commit. */
export async function startUpdate(
  context: RunContext,
  { reopening, limit }: { reopening: boolean; limit: number },
  json: boolean,
  io: Io,
): Promise<number> {
  const { root, store, run, work } = context
  if (!run.branch || !(reopening || run.phase === 'building'))
    throw new CliError(
      `${run.slug} has no build to update: it is ${run.phase}.`,
      EXIT.refused,
      `start the build with wl build start ${run.slug}.`,
    )
  const update = mergeBase(root, work, run)
  const short = update.base.slice(0, 7)
  if (!update.upToDate) {
    if (reopening)
      appendEvent(store, run.id, root, {
        ...{ type: 'build.reopened', limit, update: true },
        ...(io.unattended ? { unattended: true } : {}),
      })
    appendEvent(store, run.id, root, {
      type: 'build.updating',
      base: update.base,
      conflicts: update.conflicts,
    })
  }
  if (work !== root && !update.conflicts.length) {
    const setup = await prepareBuildSetup(context, configOrNull(work), io.env)
    if (setup) io.err(`Setup: ${setup.command} (${setup.seconds}s).`)
  }
  if (json)
    printJson(io, 'wholeloop/build-update@1', {
      run: run.id,
      slug: run.slug,
      branch: run.branch,
      base: { ref: update.target, commit: update.base },
      upToDate: update.upToDate,
      conflicts: update.conflicts,
      reopened: reopening && !update.upToDate,
    })
  else if (update.upToDate)
    io.out(`${run.branch} already contains ${update.target} (${short}). Nothing to merge.`)
  else
    io.out(
      [
        update.conflicts.length
          ? `Merged ${update.target} (${short}) into ${run.branch}, with conflicts in:`
          : `Merged ${update.target} (${short}) into ${run.branch}, with no conflicts.`,
        ...update.conflicts.map((file) => `- ${file}`),
        ...(run.worktree ? [`Building in ${buildingIn(root, run.worktree, io.cwd)}/.`] : []),
        update.conflicts.length
          ? `Next: resolve each file with your editing tool, keeping both changes where they are both meant, and remove every conflict marker. Then run wl check --for ${run.slug}; wl build commit ${run.slug} concludes the merge, and wl pr ${run.slug} pushes it.`
          : `Next: run wl check --for ${run.slug}; wl build commit ${run.slug} concludes the merge, and wl pr ${run.slug} pushes it.`,
      ].join('\n'),
    )
  return EXIT.ok
}
