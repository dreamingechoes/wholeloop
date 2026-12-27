// Whether a change needs checks that its builder does not see, and what they prove for a policy (#684).
// The person says it in the grant, which keeps the difficulties that they saw: a setting that changes
// later cannot take one away.
import type { RunContext } from '../build/context.js'
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import { LEVELS, type Level } from '../plan/difficulty.js'
import { reservedStands, UNREAD } from '../plan/reserved.js'
import { type Choice, choiceName, sameModel } from '../run/choice.js'
import { count as amount } from '../shared/count.js'
import type { RunState } from '../state/run-state.js'
import { readUserConfig } from '../state/store.js'
import type { Policy } from './policy.js'

type Key = 'reserve-client' | 'reserve-model' | 'reserved-for' | 'reserved-limit'
const chosen = (root: string, store: string, key: Key) =>
  [readConfig(root), readUserConfig(store)]
    .map((layer) => settingIn(layer, key))
    .find((value) => value !== undefined && value !== '')

/** The difficulties that get them from a model, by the settings of now. */
export const reservedLevels = (root: string, store: string): Level[] => {
  const names = String(chosen(root, store, 'reserved-for') ?? SETTINGS['reserved-for'].default)
  return LEVELS.filter((level) => names.split(',').includes(level))
}

/** How many reserved checks a change can have, at most. */
export const reservedLimit = (root: string, store: string) =>
  Number(chosen(root, store, 'reserved-limit') ?? SETTINGS['reserved-limit'].default)

/** The difficulty of a run. One that says nothing is normal. */
export const levelOfRun = (run: Pick<RunState, 'difficulty'>): Level =>
  run.difficulty?.level ?? 'normal'

const byChoice = (root: string, store: string) =>
  Boolean(chosen(root, store, 'reserve-client') ?? chosen(root, store, 'reserve-model'))

/** Whether some work of this repository gets reserved checks from a model. */
export const reservesHere = (root: string, store: string, { reserved }: Pick<Policy, 'reserved'>) =>
  Boolean(reserved) || (byChoice(root, store) && reservedLevels(root, store).length > 0)

/** Required by the grant, wanted by a setting, or neither. */
export function reservedNeed(
  { root, store, run }: Pick<RunContext, 'root' | 'store' | 'run'>,
  { reserved }: Pick<Policy, 'reserved'>,
): 'required' | 'wanted' | null {
  const level = levelOfRun(run)
  if (reserved) return reserved.for.includes(level) ? 'required' : null
  return byChoice(root, store) && reservedLevels(root, store).includes(level) ? 'wanted' : null
}

/** Why a policy that needs them cannot go on with these models, with what to change, or null. */
export function sameModelStop(
  writer: Choice,
  builders: readonly Choice[],
): { message: string; next: string } | null {
  const builder = builders.find((one) => sameModel(writer, one))
  if (!builder) return null
  const unnamed = !builder.model || !writer.model
  return {
    message: unnamed
      ? `Reserved checks need another model than the build, and wl cannot tell ${choiceName(writer)} from ${choiceName(builder)}, because one of them is the default of its client.`
      : `Reserved checks need another model than the build, and ${choiceName(writer)} would do both.`,
    next: `${unnamed ? 'name both with wl config set build-model <model> --user and' : 'choose another one with'} wl config set reserve-model <model> --user, and its client with reserve-client when it is not the same.`,
  }
}

/** With nothing that they can hold, building it first would only spend what the person has to decide on. */
export const noneReserved = (slug: string): [message: string, next: string] => [
  'The policy needs reserved checks, and none was left for this task. Nothing was built.',
  `See what was left out with wl plan reserve ${slug}. Write one there, and approve it with wl plan check ${slug} and wl plan approve ${slug}, or grant the policy again without --reserved.`,
]

/**
 * Why a policy cannot take these files yet, or null. A person who took a rule that failed has decided
 * about it for these very files, so nobody asks them the same thing again.
 */
export function reservedProblem(
  context: Pick<RunContext, 'root' | 'store' | 'run'>,
  policy: Pick<Policy, 'reserved'>,
): string | null {
  const { store, run } = context
  if (reservedNeed(context, policy) !== 'required') return null
  const seen = run.lastCheck?.reserved
  const stands = seen && run.reserved?.hash === seen.hash && reservedStands(store, run)
  return stands && (!seen.failed.length || seen.accepted)
    ? null
    : 'The policy needs reserved checks that passed on these files.'
}

/** What they say about these files, for the evidence of a decision. */
export function reservedProof({ lastCheck, reserved }: RunState): string {
  const seen = lastCheck?.reserved
  if (!seen) return ''
  const many = `reserved ${seen.count === 1 ? 'check' : 'checks'}`
  const by = reserved?.by ? ` ${UNREAD}` : ''
  if (!seen.failed.length) return ` ${amount(seen.count)} ${many} passed.${by}`
  return seen.accepted
    ? ` ${seen.failed.length} of ${amount(seen.count)} ${many} failed, and the person took it.${by}`
    : ''
}
