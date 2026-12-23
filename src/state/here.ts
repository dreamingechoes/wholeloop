// What wl prints without a command in a person's own terminal (#488): the work that needs them, as
// wl status says it, and the next command, as wl next does.
import { existsSync } from 'node:fs'
import { requireRoot } from '../check/command.js'
import { chainOn } from '../check/config.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { skillInvoker } from '../cli/skill.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress } from '../learn/checkpoints.js'
import { successIn } from '../learn/decision-due.js'
import { withInterruption } from '../run/interruption.js'
import { attentionOf } from './attention.js'
import type { RunEvent } from './events.js'
import { storeRoot } from './location.js'
import { formatNext, nextForRepository } from './next.js'
import { listRuns } from './runs.js'
import { formatRuns, statusRuns } from './status.js'

export const here: Command = {
  summary: 'Say what needs you here',
  usage: ['wl'],
  async run(_args, io) {
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const events = new Map<string, RunEvent[]>()
    const recorded = listRuns(store, { repo: root, events })
    const among = statusRuns(
      addCheckpointProgress(store, recorded),
      existsSync,
      successIn(store),
    ).map((run) => withInterruption(store, run))
    const theirs = among
      .filter((run) => attentionOf(run, events.get(run.id) ?? [], among).group !== 'other')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    if (theirs.length)
      io.out(
        `${formatRuns(theirs, false, skillInvoker(io.env, root), () => hostFor(root, io.env).change, { events, now: io.clock?.now() ?? Date.now(), among })}\n\n`,
      )
    io.out(formatNext(nextForRepository(store, root, io.env, true), chainOn(root)))
    io.out('\nwl status shows all the work, and wl --help every command.')
    return EXIT.ok
  },
}
