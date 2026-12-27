// What a session was given to show, and when. Without it, any earlier message of the person, such as the
// one that asked for the setup, would count as their yes to something that they had not seen.

import { detectSession } from '../agent/session.js'
import { requirePlace } from '../person/place.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { storeRoot } from '../state/location.js'
import { readRepositoryState, writeRepositoryState } from '../state/store.js'
import { personDecides } from './decision.js'
import { storedPolicy } from './policy.js'

/** The setup was the first to show something, and one record is enough: only the last one counts. */
const STATE = 'setup'

/**
 * Remember that a session was given this to show now. In a terminal there is nothing to remember,
 * because the person reads it there.
 */
export function noteShown(root: string, io: Io, summary: string): void {
  if (detectSession(io.env))
    writeRepositoryState(storeRoot(io.env), STATE, root, { at: new Date().toISOString(), summary })
}

function shownAt(root: string, io: Io, summary: string): number | null {
  try {
    const shown = readRepositoryState(storeRoot(io.env), STATE, root) as {
      at: string
      summary: string
    } | null
    return shown?.summary === summary ? Date.parse(shown.at) || null : null
  } catch {
    // What cannot be read was not shown, and showing it again is one command.
    return null
  }
}

/**
 * Only the person gives a policy, and a session does not answer for them: a client that cannot ask can
 * take what is recommended as the answer. It is asked before the first write, so a refusal leaves
 * nothing.
 */
export function requirePerson(root: string, io: Io, summary: string, terminal: string): void {
  const previous = storedPolicy(storeRoot(io.env), root)
  const since = Date.parse(previous?.changedAt ?? '') || 0
  const shown = detectSession(io.env) ? shownAt(root, io, summary) : 0
  requirePlace(io, 'nothing was written')
  if (shown === null)
    throw new CliError(
      'Nobody has read what this sets yet, so nothing was written.',
      EXIT.refused,
      'run the same command with --preview, show all of it to the person and wait for their answer.',
    )
  try {
    personDecides(root, io, Math.max(since, shown))
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    throw new CliError(`${error.message} Nothing was written.`, EXIT.refused, terminal)
  }
}
