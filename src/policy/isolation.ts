// A policy can require that its turns have an environment whose limits were tried (#610). The last trial
// is kept, and it counts for as long as what it tried is the same.
import {
  AgentEnvironmentError,
  agentEnvironment,
  requireProjectEnvironment,
} from '../agent/environment.js'
import {
  howIsolated,
  type Line,
  type Trial,
  type TrialPlace,
  tryEnvironment,
} from '../agent/trial.js'
import { isolationTrial } from '../contracts/isolation.js'
import { matches } from '../contracts/validate.js'
import { EXIT } from '../shared/errors.js'
import { readRepositoryState, writeRepositoryState } from '../state/store.js'
import { DAY, type Policy, WITHOUT_WALLS } from './policy.js'

/**
 * The last trial of an environment, or null. It can be of another one, so compare it before
 * trusting it.
 */
export function lastTrial(store: string, root: string): Trial | null {
  const value = readRepositoryState(store, 'isolation', root)
  return matches(isolationTrial, value) ? (value as Trial) : null
}

/** Try the limits of the environment now and keep the result, also when it is bad. */
export async function tryLimits(place: TrialPlace, now: number): Promise<Trial> {
  const trial = await tryEnvironment(place, now)
  writeRepositoryState(place.store, 'isolation', place.root, trial)
  return trial
}

const NAMES: Record<Line['limit'], string> = {
  files: 'files outside the worktree',
  records: 'records of wl',
  variables: 'variables',
  addresses: 'other addresses',
  service: 'service of the model',
  'sign-in': 'sign-in of the client',
  network: 'network',
}
const WIDTH = Math.max(...Object.values(NAMES).map((name) => name.length)) + 3
const row = ({ limit, detail }: Line) => `  ${NAMES[limit].padEnd(WIDTH)}${detail}`

/** What a trial found, first for the turns and then for the checks. */
export function trialLines(trial: Trial, when = `tried ${trial.at}`): string[] {
  const rows = (where: Line['where']) => trial.lines.filter((line) => line.where === where).map(row)
  return [
    `Environment: ${trial.environment}, ${when}`,
    ...rows('turns'),
    `Checks: ${trial.checks}, ${when}`,
    ...rows('checks'),
  ]
}

/** Only what got through, for a stop and for a notice. */
export const leaks = ({ lines }: Trial): string[] =>
  lines
    .filter(({ passed }) => !passed)
    .map(({ where, limit, detail }) => `${NAMES[limit]}, in the ${where}: ${detail}`)

const refused = (trial: Trial) =>
  new AgentEnvironmentError(
    [
      `The limits of ${trial.environment} do not hold, so no turn starts there.`,
      ...leaks(trial).map((leak) => `- ${leak}`),
    ].join('\n'),
    EXIT.refused,
    'ask the person to correct the environment. The next start tries it again.',
  )

/** Tries again only when something changed, or once a day while nobody looks. */
export async function requireIsolation(
  place: TrialPlace,
  now: number,
  daily = false,
): Promise<void> {
  const last = lastTrial(place.store, place.root)
  if (
    last?.passed &&
    place.clients.every((client) => last.clients.includes(client)) &&
    !(daily && now - Date.parse(last.at) >= DAY) &&
    last.how === (await howIsolated(place))
  )
    return
  const trial = await tryLimits(place, now)
  if (!trial.passed) throw refused(trial)
}

/** Where the turns of a policy run, in the words of the person who grants it. */
export function isolationLines(
  policy: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  now: number,
): string[] {
  const trial = policy.isolated ? lastTrial(store, root) : null
  if (trial)
    return trialLines(trial, now - Date.parse(trial.at) < 60_000 ? 'tried just now' : undefined)
  try {
    const environment = agentEnvironment(root, env)
    if (environment) requireProjectEnvironment(environment, root, env)
    return [
      environment
        ? `The turns run in ${environment.location}, and nobody tried its limits. Grant without --without-walls to require them.`
        : `${WITHOUT_WALLS} The commands that they may use are limited, which stops a mistake and is not a wall.`,
    ]
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)]
  }
}
