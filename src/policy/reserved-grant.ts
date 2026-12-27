// What a grant says of the checks that a builder does not see (#684), and when it cannot ask for them.

import { reservingOutlook } from '../cost/reserving.js'
import { LEVELS } from '../plan/difficulty.js'
import { choiceName, sameModel } from '../run/choice.js'
import { buildersOf, currentChoices, reserveChoices } from '../run/clients.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { listRuns } from '../state/runs.js'
import type { Policy } from './policy.js'
import { reservedLevels, reservedLimit, reservesHere, sameModelStop } from './reserved.js'

interface Place {
  root: string
  store: string
  env: NodeJS.ProcessEnv
}

/** The turns that would write them here, or null when no work gets any. */
export function reservingOf(
  { root, store, env }: Place,
  policy: Pick<Policy, 'reserved' | 'until'>,
) {
  if (policy.until === 'planned' || !reservesHere(root, store, policy)) return null
  const levels = policy.reserved?.for ?? reservedLevels(root, store)
  const { writer, reader } = reserveChoices(root, store, env)
  const builders = buildersOf(currentChoices(root, store, env), levels)
  const plain = ({ client, model }: typeof writer) => ({ client, model })
  return {
    required: Boolean(policy.reserved),
    for: levels,
    limit: reservedLimit(root, store),
    ...{ writer: plain(writer), reader: plain(reader) },
    ...(builders.some((builder) => sameModel(writer, builder)) ? { sameModel: true as const } : {}),
    usually: reservingOutlook(listRuns(store), { writer, reader }, root),
  }
}

/** Refused before the policy exists, because every task of it would stop for the same reason. */
export function reservedFrom(
  asked: boolean,
  { points, until }: Pick<Policy, 'points' | 'until'>,
  place: Place,
  usage: string,
): Policy['reserved'] {
  if (!asked) return undefined
  if (until === 'planned' || !points.some((point) => point !== 'spec'))
    throw usageError(
      '--reserved needs a point that accepts a build: result, ready, integrate.',
      usage,
    )
  const { root, store, env } = place
  const covered = reservedLevels(root, store)
  const same = sameModelStop(
    reserveChoices(root, store, env).writer,
    buildersOf(currentChoices(root, store, env), covered),
  )
  if (same) throw new CliError(same.message, EXIT.refused, same.next)
  return { for: covered }
}

/**
 * What the person reads about the reserved checks before they give the policy. Empty when it has
 * none.
 */
export function reservedLines(policy: Policy, place: Place): string[] {
  const own = reservingOf(place, policy)
  if (!own) return []
  const kind = own.for.length === LEVELS.length ? '' : `${own.for.join(' or ')} `
  const same = own.sameModel
    ? policy.reserved
      ? [
          `  ${choiceName(own.writer)} would also build now, so each change would wait. Choose another one with wl config set reserve-model <model> --user.`,
        ]
      : ['  It can also be the one that builds, and the pull request says it.']
    : []
  return [
    `Each ${kind}change ${own.required ? 'needs' : 'gets'} reserved checks: up to ${own.limit}, written by ${choiceName(own.writer)}${own.sameModel ? '' : ', which does not build it'}.`,
    `  A second reader, ${choiceName(own.reader)}, takes away the ones that the task does not ask for.`,
    '  The builder only learns the rule that failed.',
    ...same,
    `  They are two more turns. ${own.usually}.`,
    ...(policy.isolated
      ? []
      : [
          '  The builder could look for them when its turns run on this machine. Grant with --isolated to keep it away from them.',
        ]),
  ]
}
