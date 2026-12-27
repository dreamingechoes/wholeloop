// A question: what was read for it and how each finding was checked.
import { carried, ended, lookedAt, started, withResult } from '../brief-check.js'
import { withAngle } from '../research-angles.js'
import type { RunState } from '../run-state.js'
import type { EventOf, Reducers } from './area.js'

function readAngle(
  state: RunState,
  event: EventOf<
    | 'discover.angle'
    | 'discover.angle-reading'
    | 'discover.angle-found'
    | 'discover.angle-read'
    | 'discover.angle-looked'
    | 'discover.angle-turn'
  >,
) {
  if (state.research) {
    const angles = withAngle(state.research.angles, event)
    if (angles) state.research.angles = angles
  }
}

function spend(state: RunState, event: EventOf<'discover.checked' | 'discover.finished'>) {
  if (state.research)
    state.research = { ...state.research, budget: event.budget, spent: event.spent }
  if (event.type === 'discover.finished') {
    state.phase = 'briefed'
    const { answer, findings } = event
    if (state.research && event.looked)
      state.research.check = lookedAt(event.looked, event.at, answer ?? '')
    else if (state.research?.check && answer !== undefined && findings)
      state.research.check = carried(state.research.check, { answer, findings })
    if (state.research && event.without) state.research.without = event.without
    if (state.research && event.found) state.research.found = event.found
  }
}

export const researchEvents = {
  'discover.verifying'(state, event) {
    if (state.research) {
      const { client, model } = event
      state.research.check = started(state.research.check, event)
      // A check that is cut short has spent something, and nobody knows how much.
      state.research.checkCosts = [
        ...(state.research.checkCosts ?? []),
        { client, model, seconds: 0, tokens: null },
      ]
    }
  },
  'discover.result'(state, event) {
    if (state.research?.check?.id === event.check)
      state.research.check = withResult(state.research.check, event)
  },
  'discover.verified'(state, event) {
    if (state.research?.check?.id === event.check) {
      state.research.check = ended(state.research.check, event)
      const cost = state.research.checkCosts?.at(-1)
      if (cost) Object.assign(cost, { seconds: event.seconds, tokens: event.tokens })
    }
  },
  'discover.angle': readAngle,
  'discover.angle-reading': readAngle,
  'discover.angle-found': readAngle,
  'discover.angle-read': readAngle,
  'discover.angle-looked': readAngle,
  'discover.angle-turn': readAngle,
  'discover.checked': spend,
  'discover.finished': spend,
} satisfies Partial<Reducers>
