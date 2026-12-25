// The grant behind "work alone" (#627). It is the same policy that wl policy grant gives, with its limits
// said before the person gives it, and nothing about it is ever written for a team.
import type { Io } from '../cli/io.js'
import { PRESETS, policyCommand } from '../policy/command.js'
import { personDecides } from '../policy/decision.js'
import { storedPolicy } from '../policy/policy.js'
import { storeRoot } from '../state/location.js'

/** What each angle of the review has to give, when nobody chose another minimum. */
export const MINIMUM = 8
const DAYS = 7
const GRANT = [
  ...['policy', 'grant', '--preset', 'week', '--until', 'draft', '--points', 'spec,result'],
  ...['--kinds', 'fix,feat', '--review', 'angles', '--questions', 'model'],
  ...['--expires', String(DAYS)],
]

const thousands = (value: number) => `${value / 1000}k`
const hours = (seconds: number) => `${seconds / 3600} ${seconds === 3600 ? 'hour' : 'hours'}`

export function aloneLines(minimum: number, queue: boolean): string[] {
  const { attempts, maxDiff, runs, tokens, seconds } = PRESETS.week
  return [
    'wl approves the spec and commits the result, for fixes and features that start from a task.',
    `It stops at a draft pull request. Reading it and merging it are yours.`,
    `Before each commit, a review from several angles has to give ${minimum} or more in every one.`,
    `For each change: ${attempts} attempts, ${maxDiff} changed lines, ${thousands(tokens.run)} tokens and ${hours(seconds.run)}.`,
    `For each day: ${runs} changes, ${thousands(tokens.day)} tokens and ${hours(seconds.day)}.`,
    `It ends in ${DAYS} days. wl policy revoke ends it before, and wl config set approvals spec brings each spec back to you.`,
    ...(queue
      ? []
      : [
          'There is no list of tasks yet, so each spec still waits for you: nobody else has asked for that work.',
        ]),
  ]
}

/** Only the person gives a policy. It is asked before the first write, so a refusal leaves nothing. */
export function requirePerson(root: string, io: Io): void {
  const previous = storedPolicy(storeRoot(io.env), root)
  personDecides(root, io, Date.parse(previous?.changedAt ?? '') || 0)
}

/** Gives the policy once its settings are written, and returns its id. */
export async function grantAlone(root: string, io: Io): Promise<string> {
  await policyCommand.run(GRANT.slice(1), { ...io, out() {} })
  return storedPolicy(storeRoot(io.env), root)?.id ?? ''
}
