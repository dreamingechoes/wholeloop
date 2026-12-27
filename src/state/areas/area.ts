// What every area of a run shares. An area takes its events one by one, and changes the state for each.
import type { EventType, Heard, RunEvent } from '../events.js'
import type { Option } from '../opposing-case.js'
import type { RunState } from '../run-state.js'

export type EventOf<T extends EventType> = Extract<RunEvent, { type: T }>

/** One function for each type of event. It returns `ended` when nothing after it can change the run. */
export type Reducers = {
  // biome-ignore lint/suspicious/noConfusingVoidType: most of them only change the state.
  [T in EventType]: (state: RunState, event: EventOf<T>) => 'ended' | void
}

/** Which option the person had read a case against when they decided. */
export const seenCase = ({ against }: { against?: Option }) => (against ? { against } : {})

/** The builder was told these comments of the pull request, so nothing waits for them any more. */
export function tellComments(state: RunState, ids: string[] | undefined) {
  if (!ids?.length) return
  state.toldComments = [...new Set([...(state.toldComments ?? []), ...ids])]
  delete state.waitingComments
}

/** Keeps whether the latest decision went unchecked, so wl status can say so (#275). */
export function heardFrom(state: RunState, heard: Heard | undefined): void {
  if (heard === 'unknown') state.unheard = true
  else delete state.unheard
}
