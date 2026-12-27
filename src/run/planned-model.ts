// Which model a plan's level leads to (#489), for the request to approve and what follows it.
import { detectSession } from '../agent/session.js'
import { type Difficulty, difficultyOf, difficultyText } from '../plan/difficulty.js'
import type { Spec } from '../plan/spec.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { buildChoice, type Choice, choiceName } from './choice.js'
import { currentChoices } from './clients.js'

export interface PlannedDifficulty extends Difficulty, Choice {
  /** Set for the slices of an initiative. */
  slug?: string
}

/** The level of a change, from its spec or from its slice in the approved initiative. */
export function plannedLevel(store: string, root: string, run: RunState, spec: Spec) {
  const parent = run.partOf
  const initiative =
    parent && listRuns(store, { repo: root }).find((other) => other.id === parent.run)
  const name = run.sliceSlug ?? run.slug
  return difficultyOf(
    spec,
    initiative && {
      initiative: initiative.slug,
      slice: initiative.slices?.find(({ slug }) => slug === name),
    },
  )
}

/** A run keeps the models it started with, so its own record goes before the settings. */
export function builderOf(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  { headless }: Pick<RunState, 'headless'>,
  { level }: Pick<Difficulty, 'level'>,
): { choice: Choice; byLevel: boolean } {
  const steps = headless?.steps ?? currentChoices(root, store, env)
  const { client, model } = buildChoice(steps, level)
  return { choice: { client, model }, byLevel: Boolean(steps.levels) }
}

/** The level of a plan with the model that would build it. */
export const plannedLine = ({ slug, client, model, ...difficulty }: PlannedDifficulty) =>
  `${slug ? `${slug}: ` : ''}${difficultyText(difficulty)}. wl run builds it with ${choiceName({ client, model })}.`

/**
 * The client of the settings, when the session that would go on to build is another one. Without a
 * level in the settings nobody asked for that, and the session builds as it always did.
 */
export function otherClient(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  run: RunState,
  difficulty: Difficulty | null,
): (Choice & { command: string }) | null {
  const session = detectSession(env)
  if (!session) return null
  const { choice, byLevel } = builderOf(root, store, env, run, difficulty ?? { level: 'normal' })
  return byLevel && choice.client !== session.client
    ? { ...choice, command: `wl run ${run.slug}` }
    : null
}
