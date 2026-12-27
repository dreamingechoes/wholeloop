// The turns of a client in a run, and why the run stopped.
import { type Reducers, tellComments } from './area.js'

export const turnsEvents = {
  'headless.started'(state, event) {
    state.headless = {
      started: event.at,
      client: event.client,
      model: event.model,
      ...(event.steps ? { steps: event.steps } : {}),
      turns: state.headless?.turns ?? [],
      ...(state.headless?.movedUp ? { movedUp: state.headless.movedUp } : {}),
    }
  },
  'headless.turn-started'(state, event) {
    if (state.headless)
      state.headless.current = {
        step: event.step,
        at: event.at,
        ...(event.review ? { review: event.review } : {}),
        ...(event.angles ? { angles: event.angles } : {}),
        ...(event.reserves ? { reserves: event.reserves } : {}),
      }
  },
  'headless.interrupted'(state, event) {
    if (state.headless) state.headless.interrupted = event.interruption
  },
  'headless.turn'(state, event) {
    // Older turns did not say what they ran with, but the run around them did.
    state.headless?.turns.push({
      ...event.turn,
      ...(event.turn.client || !event.turn.session
        ? {}
        : { client: event.turn.session.client, model: state.headless.model }),
    })
    // The angles of a review work at the same time, so one that ended says nothing of the rest.
    if (!event.turn.angle) delete state.headless?.current
  },
  'guide.given'(state, event) {
    state.guides = [...(state.guides ?? []), { at: event.at, step: event.step, name: event.name }]
  },
  'headless.moved-up'(state, event) {
    if (state.headless) {
      const { at, from, to, before, after, attempts } = event
      state.headless.movedUp = { at, from, to, before, after, attempts }
    }
  },
  'headless.stopped'(state, event) {
    tellComments(state, event.stop.comments)
    if (state.headless) {
      state.headless.stop = event.stop
      delete state.headless.current
      delete state.headless.interrupted
      // Older turns did not flag refusals. The stopped event identifies the last turn
      // when it is from the current invocation and the same step.
      const last = state.headless.turns.at(-1)
      if (
        last &&
        last.at >= state.headless.started &&
        event.stop.reason === 'refused' &&
        event.stop.step === last.step
      )
        last.refused = true
    }
  },
} satisfies Partial<Reducers>
