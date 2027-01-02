// The grant behind "work alone" (#627). It is the same policy that wl policy grant gives, with its limits
// said before the person gives it, and nothing about it is ever written for a team.

import { authorsLine } from '../factory/authors.js'
import { grant } from '../policy/give.js'
import { PRESETS } from '../policy/grant.js'
import { storedPolicy, WITHOUT_WALLS } from '../policy/policy.js'
import { requirePerson as requireShown } from '../policy/shown.js'
import type { Io } from '../shared/io.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'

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

/** What the person reads before they let `wl` work alone. */
export function aloneLines(
  minimum: number,
  /** Whose tasks count, when there is a queue. */
  authors: string[] | null,
  withoutWalls: boolean,
): string[] {
  const { attempts, maxDiff, runs, seconds } = PRESETS.week
  return [
    'wl approves the spec and commits the result, for fixes and features that start from a task.',
    'It stops at a draft pull request. Reading it and merging it are yours. wl never merges with this. wl policy grant --until merged says what it would need.',
    `Before each commit, a review from several angles has to give ${minimum} or more in every one.`,
    `For each change: ${attempts} attempts, ${maxDiff} changed lines, ${thousands(TOKENS.run)} tokens and ${hours(seconds.run)}.`,
    `For each day: ${runs} changes, ${thousands(TOKENS.day)} tokens and ${hours(seconds.day)}.`,
    withoutWalls
      ? WITHOUT_WALLS
      : 'Its turns and their checks work behind walls, which wl tries before the policy counts.',
    `It ends in ${DAYS} days. wl policy revoke ends it before, and wl config set approvals spec brings each spec back to you.`,
    ...(authors
      ? authorsLine({ queue: 'tasks', authors })
      : [
          'There is no list of tasks yet, so each spec still waits for you: nobody else has asked for that work.',
        ]),
  ]
}

/** The person gives the policy, once they have read what it lets wl do. */
export const requirePerson = (root: string, io: Io, summary: string): void =>
  requireShown(
    root,
    io,
    summary,
    'ask the person to run wl setup in their own terminal, which asks the same.',
  )

/** Gives the policy once its settings are written, and returns its id. */
export async function grantAlone(root: string, io: Io, withoutWalls: boolean): Promise<string> {
  await grant(
    [...GRANT.slice(2), ...(withoutWalls ? ['--without-walls'] : [])],
    {
      ...io,
      out() {},
      err() {},
      // Its yes came with the rest of the setup.
      ...(io.confirm ? { confirm: async () => 'y' } : {}),
    },
    requireRoot(io.cwd),
    storeRoot(io.env),
    true,
  )
  return storedPolicy(storeRoot(io.env), root)?.id ?? ''
}
