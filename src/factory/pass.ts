// What one pass of the factory carries from its first step to its last, and what a change has spent in it.
import type { Binding } from '../integrations/bindings.js'
import type { Policy } from '../policy/policy.js'
import { CliError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { readRun } from '../state/store.js'

export interface Share {
  tokens: number
  seconds: number
}

export interface Factory {
  root: string
  store: string
  io: Io
  usage: string
  options: { client?: string; model?: string }
  notes: string[]
  /** The policy and bindings in force now. Throws once intake has to close. */
  authorized(): { current: Policy; comment?: Binding }
}

/**
 * The reason of an error for a note. Only the refusals of `wl` say theirs, because the text of
 * another program could have anything.
 */
export function cause(error: unknown) {
  return error instanceof CliError ? error.message : 'A repository command failed.'
}

/** What a run used since a moment, for the share of the day it may still be using. */
export function spentSince(store: string, run: RunState | null, since: number): Share {
  const spent = { tokens: 0, seconds: 0 }
  for (const event of run ? readRun(store, run.id) : [])
    if (event.type === 'headless.turn' && Date.parse(event.turn.at) >= since) {
      spent.tokens += event.turn.tokens ?? 0
      spent.seconds += event.turn.seconds
    }
  return spent
}
