// The grant behind "work alone" (#627). It is the same policy that wl policy grant gives, with its limits
// said before the person gives it, and nothing about it is ever written for a team.
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { detectSession } from '../cli/session.js'
import { PRESETS, policyCommand } from '../policy/command.js'
import { personDecides } from '../policy/decision.js'
import { storedPolicy } from '../policy/policy.js'
import { storeRoot } from '../state/location.js'
import { readRepositoryState, writeRepositoryState } from '../state/store.js'

/** What each angle of the review has to give, when nobody chose another minimum. */
export const MINIMUM = 8
const DAYS = 7
// Four angles read every change, and in some models that alone costs more than the preset of a week.
const TOKENS = { run: 60_000, day: 160_000 }
const GRANT = [
  ...['policy', 'grant', '--preset', 'week', '--until', 'draft', '--points', 'spec,result'],
  ...['--kinds', 'fix,feat', '--review', 'angles', '--questions', 'model'],
  ...['--tokens', `${TOKENS.run},${TOKENS.day}`, '--expires', String(DAYS)],
]

const thousands = (value: number) => `${value / 1000}k`
const hours = (seconds: number) => `${seconds / 3600} ${seconds === 3600 ? 'hour' : 'hours'}`

export function aloneLines(minimum: number, queue: boolean): string[] {
  const { attempts, maxDiff, runs, seconds } = PRESETS.week
  return [
    'wl approves the spec and commits the result, for fixes and features that start from a task.',
    `It stops at a draft pull request. Reading it and merging it are yours.`,
    `Before each commit, a review from several angles has to give ${minimum} or more in every one.`,
    `For each change: ${attempts} attempts, ${maxDiff} changed lines, ${thousands(TOKENS.run)} tokens and ${hours(seconds.run)}.`,
    `For each day: ${runs} changes, ${thousands(TOKENS.day)} tokens and ${hours(seconds.day)}.`,
    `It ends in ${DAYS} days. wl policy revoke ends it before, and wl config set approvals spec brings each spec back to you.`,
    ...(queue
      ? []
      : [
          'There is no list of tasks yet, so each spec still waits for you: nobody else has asked for that work.',
        ]),
  ]
}

const STATE = 'setup'
const TERMINAL = 'ask the person to run wl setup in their own terminal, which asks the same.'

/**
 * Remembers what a session was given to show, and when. Without it, any earlier message of the
 * person, such as the one that asked for the setup, would count as their yes to something that they
 * had not seen.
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
export function requirePerson(root: string, io: Io, summary: string): void {
  const previous = storedPolicy(storeRoot(io.env), root)
  const since = Date.parse(previous?.changedAt ?? '') || 0
  const shown = detectSession(io.env) ? shownAt(root, io, summary) : 0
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
    throw new CliError(`${error.message} Nothing was written.`, EXIT.refused, TERMINAL)
  }
}

/** Gives the policy once its settings are written, and returns its id. */
export async function grantAlone(root: string, io: Io): Promise<string> {
  await policyCommand.run(GRANT.slice(1), { ...io, out() {} })
  return storedPolicy(storeRoot(io.env), root)?.id ?? ''
}
