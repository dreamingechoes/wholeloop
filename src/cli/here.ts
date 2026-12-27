// What wl prints without a command in a person's own terminal (#488): the work that needs them, as
// wl status says it, and the next command, as wl next does.
import { existsSync } from 'node:fs'
import { skillInvoker } from '../agent/skill.js'
import { chainOn } from '../check/chosen.js'
import { hostFor } from '../hosts/index.js'
import { addCheckpointProgress } from '../learn/checkpoints.js'
import { successIn } from '../learn/decision-due.js'
import { withInterruption } from '../run/interruption.js'
import type { Command } from '../shared/command.js'
import { EXIT } from '../shared/errors.js'
import { requireRoot } from '../shared/root.js'
import type { RunEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { listRuns } from '../state/runs.js'
import { attentionOf } from '../status/attention.js'
import { formatNext, nextForRepository } from '../status/next.js'
import { formatRuns, statusRuns } from '../status/runs.js'

export const here: Command = {
  summary: 'Say what needs you here',
  forms: [{ usage: 'wl', does: 'Say what waits for you here, and what to do next.' }],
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
      .filter((run) => attentionOf(run, events.get(run.id) ?? []).group !== 'other')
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
