// The controller may finish several turns inside preparation. A review
// ends once for the whole set, after its decision has reached the store.
import type { Io } from '../shared/io.js'
import { oneLine } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { type Drive, lookup } from './driving.js'
import { historyLines, recordedHistory } from './history.js'

/** The factory drives the same turns but writes one summary for its queue.
 * Only the run command has a person watching the phase boundaries. */
export type PhaseIo = Io & { progress?: (line: string) => void }

/** Use the admitted turn's choices. Concurrent readers start together. */
export function announceStart(
  io: PhaseIo,
  run: RunState,
  phase: string,
  readers: string[],
  round?: number,
) {
  if (!io.progress) return
  const prior = recordedHistory(run).filter((row) => row.phase === phase)
  const n = round ?? prior.length + 1
  const label = `Started ${phase} ${n}`
  const names = [...new Set(readers)].join(', ')
  io.progress(names ? `${label}  ${oneLine(names, 78 - label.length)}` : label)
}

/** A policy stop before any turn has no new work to report. */
export function announceEnd(drive: Drive, before: RunState) {
  if (!drive.io.progress) return
  const count = before.headless?.turns.length ?? 0
  const run = lookup(drive).run
  const turns = run.headless?.turns ?? []
  if (turns.length === count) return
  const last = recordedHistory(run).at(-1)
  if (last) drive.io.progress(`Ended ${historyLines([last], 74)[0]}`)
}
