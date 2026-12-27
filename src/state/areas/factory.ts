// What the factory did with a run: its card, its notices and the task it comes from.
import { type Reducers, tellComments } from './area.js'

export const factoryEvents = {
  'factory.stopped'(state, event) {
    state.factoryStop = event.stop
    tellComments(state, event.stop.comments)
  },
  'factory.worktree'(state, event) {
    state.planningWorktree = event.path
  },
  'factory.moved'(state, event) {
    state.card = event.card
  },
  'factory.seen'(state, event) {
    state.seen = [
      ...(state.seen ?? []).filter(({ action }) => action !== event.seen.action),
      { ...event.seen, at: event.at },
    ]
  },
  'factory.commented'(state, event) {
    state.trackerComment = event.state
  },
  'task.noted'(state, event) {
    if (event.note) state.taskNote = event.note
    else delete state.taskNote
  },
  'task.accepted'(state, event) {
    state.tasksAccepted = [...(state.tasksAccepted ?? []), event.task]
  },
} satisfies Partial<Reducers>
