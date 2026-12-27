// Letting a policy record releases and follow rollouts (#647). The grant keeps each command as the person
// read it, because it changes what users see with nobody there.
import { spawnSync } from 'node:child_process'
import type { exposeGrant } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { factoryPreference } from '../factory/settings.js'
import { resolveBindings } from '../integrations/bindings.js'
import { canRefuse, flagChange } from '../rollout/exposure.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { program } from '../shared/program.js'
import type { Policy } from './policy.js'

type Flag = Value<typeof exposeGrant>['flags'][number]
export const EXPOSED =
  'wl policy grant --until exposed --points spec,result,ready,merge,release,expose --review angles --expose <flag>=50'

const releaseConditions = (merges: boolean) => [
  `wl records the release of ${merges ? 'what it merged' : 'what you merged'}, with its notes.`,
  '  It needs   a deployment that the code host says ended well',
  '  It leaves  a deployment that failed, or that nobody reported, with you',
]

/** The conditions for recording a release, which depend on whether the policy also merges. */
export const releaseFrom = (merges: boolean): NonNullable<Policy['release']> => ({
  conditions: releaseConditions(merges),
})

export const LEARNED =
  'wl policy grant --until learned --points spec,result,ready,merge,release,learn --review angles --follow-ups'

/** What the numbers decide. The rule is in learn/verdict.ts, and no model has a part in it. */
export function learnFrom(iterations: number, followUps: boolean): NonNullable<Policy['learn']> {
  return {
    iterations,
    ...(followUps ? { followUps: true as const } : {}),
    conditions: [
      'wl decides about each change that it built, once its last date to measure came.',
      '  Keep       when every measure reached its target and every guardrail held',
      `  Iterate    when a measure did not, up to ${iterations} ${iterations === 1 ? 'attempt' : 'attempts'} in a row`,
      '  Remove     when a guardrail is crossed',
      '  It leaves  what has no data, no baseline or needs a person, with you',
      followUps
        ? '  Next task  goes where your tasks are, and then follows this same policy'
        : '  Next task  stays as a proposal, and you send it',
      '  To end it  wl policy revoke, or wl learn <slug> --decision to change one',
    ],
  }
}

/** A template can be words for the person, and those cannot be run. */
function startsProgram(command: string, env: NodeJS.ProcessEnv): boolean {
  const [first = ''] = command.trim().split(/\s+/)
  // An assignment or a quoted path is a command, and only the shell knows what it starts.
  if (!/^[\w./-]+$/.test(first)) return true
  return (
    spawnSync(program('sh', env), ['-c', 'command -v -- "$1" >/dev/null', 'sh', first], { env })
      .status === 0
  )
}

function grantedFlag(part: string, root: string, store: string, env: NodeJS.ProcessEnv): Flag {
  const [name = '', percent = '', extra] = part.split('=')
  const limit = Number(percent.replace(/%$/, ''))
  if (!name || extra !== undefined || !percent || !(limit > 0 && limit <= 100))
    throw usageError(
      'Give each flag the most that the policy may expose, from 1 to 100, as in --expose search=50.',
      EXPOSED,
    )
  const flag = name.startsWith('flag.') ? name : `flag.${name}`
  const binding = resolveBindings(root, store).find(({ point }) => point === flag)
  const bind = `bind it with wl config bind ${flag} command "<command that reads it>" --change "<command with {flag} and {percent}>", then grant the policy again.`
  if (binding?.channel !== 'command')
    throw new CliError(`No command reads ${flag} here.`, EXIT.refused, bind)
  const { change } = binding
  if (!change?.includes('{percent}') || !startsProgram(change, env))
    throw new CliError(
      change
        ? `The change of ${flag} is not a command that wl can run: ${change}`
        : `No command changes ${flag} here.`,
      EXIT.refused,
      bind,
    )
  return { flag, limit, read: binding.source, change }
}

const hours = (amount: number) => `${amount} ${amount === 1 ? 'hour' : 'hours'}`

/**
 * The flags that a policy may turn on and up to where. Refuses one without its command, because the
 * grant keeps the command that the person read.
 */
export function exposeFrom(
  raw: string | undefined,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): NonNullable<Policy['expose']> {
  const parts = (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length)
    throw usageError('Name each flag and the most that the policy may expose.', EXPOSED)
  const flags = parts.map((part) => grantedFlag(part, root, store, env))
  if (new Set(flags.map(({ flag }) => flag)).size < flags.length)
    throw usageError('Name each flag once.', EXPOSED)
  const wait = Number(factoryPreference(root, store, 'expose-wait'))
  return {
    ...{ flags, wait },
    conditions: [
      ...flags.flatMap(({ flag, limit, read, change }) => [
        `wl moves ${flag} with nobody there, up to ${limit}%.`,
        `  It runs    ${flagChange(flag, limit, { change })}`,
        canRefuse(change)
          ? '             It can refuse when somebody moved it'
          : '             With {from} in it, it could refuse when somebody moved it',
        `  It reads   ${read}`,
      ]),
      `  A step     follows the approved plan, and lasts ${hours(wait)} or the window of its numbers, whichever is longer`,
      '  It needs   every number of the step, read by a command, and every guardrail held',
      '  It stops   without data, or when the step needs a person',
      '  Harm       takes it back at once to the last percentage that held, and stops the factory',
      '  It never   sends a message. The draft for each audience waits for you',
      '  To end it  wl policy revoke, or wl factory stop',
    ],
  }
}
