// The controller may finish several turns inside preparation. A review
// ends once for the whole set, after its decision has reached the store.
import type { Io } from '../shared/io.js'
import { oneLine } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { type Drive, lookup } from './driving.js'
import { historyLines, recordedHistory } from './history.js'

/** Use the admitted turn's choices. Concurrent readers start together. */
export function announceStart(
  io: Io,
  run: RunState,
  phase: string,
  readers: string[],
  round?: number,
) {
  const prior = recordedHistory(run).filter((row) => row.phase === phase)
  const n = round ?? prior.length + 1
  const label = `Started ${phase} ${n}`
  const names = [...new Set(readers)].join(', ')
  io.err(names ? `${label}  ${oneLine(names, 78 - label.length)}` : label)
}

/** A policy stop before any turn has no new work to report. */
export function announceEnd(drive: Drive, before: RunState) {
  const count = before.headless?.turns.length ?? 0
  const run = lookup(drive).run
  const turns = run.headless?.turns ?? []
  if (turns.length === count) return
  const last = recordedHistory(run).at(-1)
  if (last) drive.io.err(`Ended ${historyLines([last], 74)[0]}`)
}
