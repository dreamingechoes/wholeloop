// What a policy can decide once a pull request is ready (#645). Each point is granted by its name, is in
// no preset, and stays with a person wherever the repository says so.
import { readProjectConfig, readSharedConfig } from '../check/config.js'
import { settingIn } from '../check/settings.js'
import { LATER_POINTS, type laterDecision, MERGE_METHODS } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { factoryPreference } from '../factory/settings.js'
import { hostFor } from '../hosts/index.js'
import type { MergeMethod, MergeRules } from '../hosts/types.js'
import { CliError, EXIT } from '../shared/errors.js'
import { andList } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readUserConfig } from '../state/store.js'
import type { Policy } from './policy.js'

export type LaterPoint = (typeof LATER_POINTS)[number]
export type LaterDecision = Value<typeof laterDecision>

/**
 * The points that stay with a person. Every layer counts, because a setting of one person must not take
 * away what their repository asks for.
 */
export const keptPoints = (root: string, store: string): LaterPoint[] => {
  const named = [readSharedConfig(root), readProjectConfig(root), readUserConfig(store)].flatMap(
    (layer) => String(settingIn(layer, 'policy-person') ?? '').split(','),
  )
  return LATER_POINTS.filter((point) => named.includes(point))
}

/** Why a policy cannot decide a point that this repository leaves with a person. */
export const keptLine = (point: LaterPoint) =>
  `The settings of this repository leave ${point} with a person (policy-person).`

/** Whether the policy merges here now. */
export const mergesAlone = (policy: Policy | null, root: string, store: string) =>
  Boolean(policy?.merge && !keptPoints(root, store).includes('merge'))

/** The way to merge, among those that the host accepts. */
export function mergeMethodFor(
  root: string,
  store: string,
  { methods, usual }: Pick<MergeRules, 'methods' | 'usual'>,
): MergeMethod {
  const wanted = factoryPreference(root, store, 'merge-method')
  const chosen = MERGE_METHODS.find((method) => method === wanted)
  if (chosen && !methods.includes(chosen))
    throw new CliError(
      `The code host does not accept ${chosen} here. It accepts ${andList(methods)}.`,
      EXIT.refused,
      `choose one with wl config set merge-method <${['detect', ...methods].join('|')}>.`,
    )
  const [first] = methods
  if (!first)
    throw new CliError(
      'The code host accepts no way of merging here.',
      EXIT.refused,
      'allow one in the settings of the repository on the code host.',
    )
  return chosen ?? (usual && methods.includes(usual) ? usual : first)
}

/** What is asked of the host before a merge is granted, so that the person sees it. */
export function mergeRulesOf(root: string, env: NodeJS.ProcessEnv, branch: string): MergeRules {
  const host = hostFor(root, env)
  host.requireAuth()
  try {
    return host.mergeRules(branch)
  } catch (error) {
    if (error instanceof CliError) throw error
    throw new CliError(
      'The code host did not say how this repository merges.',
      EXIT.refused,
      `check that ${host.cli} can read the repository, then grant the policy again.`,
    )
  }
}

const many = (count: number, one: string, more = `${one}s`) =>
  `${count} ${count === 1 ? one : more}`

/** What has to be true for a policy to merge here, for the person to read before they give it. */
export function mergeConditions(
  branch: string,
  { limit, revert }: Omit<NonNullable<Policy['merge']>, 'conditions'>,
  review: NonNullable<Policy['review']>,
  rules: MergeRules,
  method: MergeMethod,
  /** Whether a command reads one task, or only the queue says that it is open. Null without a queue. */
  readsTask: boolean | null,
): string[] {
  const least = Math.min(...review.angles.map(({ minimum }) => minimum))
  const checks = rules.checks.length
    ? `${rules.checks.length === 1 ? 'the check' : `the ${rules.checks.length} checks`} that the repository requires, passed on the exact commit`
    : 'every check of the pull request, at least one, the same in two passes'
  return [
    `wl merges into ${branch} with nobody there, up to ${many(limit, 'change')} a day.`,
    `  It needs   ${checks}`,
    `             a review from ${many(review.angles.length, 'angle')}, ${least} or more in each`,
    ...(readsTask === null
      ? []
      : [
          readsTask
            ? '             its task still open, asking for the same'
            : '             its task still in the queue, because nothing reads one task here (tasks.item)',
        ]),
    rules.queue
      ? '             its turn in the merge queue of the code host'
      : `             a branch that has the last ${branch}`,
    '  It never   goes around a protected branch, or merges without a check',
    `  It uses    ${method}${rules.queue ? ', unless the merge queue says another' : ''}`,
    `  After it   it waits for the pipeline of ${branch}. If that fails, it stops and ${revert ? 'takes the change back' : 'prepares the way back'}`,
    '  To end it  wl policy revoke, or wl factory stop',
  ]
}

const utcDay = (at: string) => at.slice(0, 10)

/** Counted from the recorded merges, so a restart does not give the day back. */
const mergedOn = (runs: readonly RunState[], date: string) =>
  runs.filter(({ policyMerge: merge }) => merge?.mergedAt && utcDay(merge.mergedAt) === date).length

/** How many merges the policy made today, by the date of UTC as the rest of its limits. */
export const mergesToday = (store: string, root: string, now: number) =>
  mergedOn(listRuns(store, { repo: root }), new Date(now).toISOString().slice(0, 10))

/** The record of a decision after the pull request is ready. */
export const laterProof = (
  policy: Policy,
  point: LaterPoint,
  given: Pick<LaterDecision, 'evidence' | 'angles'>,
): LaterDecision => ({ id: policy.id, point, heard: 'policy', ...given })

/** How a decision that a policy took after the pull request is told. */
export const laterLine = ({ id, point, evidence }: LaterDecision) =>
  `${point} decided by policy ${id}. ${evidence}`
