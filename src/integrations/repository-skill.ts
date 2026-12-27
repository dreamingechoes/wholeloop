// A skill prepares a local artifact. Its recorded result never stands in for delivery or a read.

import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { preparation, skillHandoff } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { sha256 } from '../install/files.js'
import { repositoryFile } from '../rules/files.js'
import { repositorySkills } from '../rules/inventory.js'
import type { RunState } from '../state/run-state.js'
import { readRun } from '../state/store.js'
import { shownPath, workFolder } from '../workspace/paths.js'
import { type Binding, resolveBindings } from './bindings.js'

export type SkillHandoff = Value<typeof skillHandoff>

export type Preparation = Value<typeof preparation>

type Scope = { root: string; store: string; run: Pick<RunState, 'id' | 'slug'> }

/**
 * What to ask of a skill of the repository, or null when the binding has none or the skill is not
 * there.
 */
export function skillHandoffFor(
  scope: Scope,
  binding: Binding | undefined,
  env: NodeJS.ProcessEnv,
  activity?: string,
): SkillHandoff | null {
  if (binding?.channel !== 'repository-skill') return null
  const rule = repositorySkills(scope.root, env).find(({ name }) => name === binding.source)
  if (!rule?.name) return null
  const artifact = `${binding.point}${activity ? `-${activity}` : ''}.md`
  return {
    point: binding.point,
    skill: rule.name,
    instructions: rule.file,
    file: shownPath(scope.root, join(workFolder(scope.root, scope.run.slug), 'prepared', artifact)),
    record: `wl prepare ${scope.run.slug} ${binding.point}${activity ? ` --activity ${activity}` : ''}`,
  }
}

/** A draft as a regular file of the work folder, wherever that is. A link could lead anywhere. */
export function draftText(scope: Scope, file: string): string | null {
  if (!isAbsolute(file)) return repositoryFile(scope.root, file)
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : null
}

/** What a skill of the repository is asked to do, for the session that has to follow it. */
export function handoffLines(handoff: SkillHandoff): string[] {
  return [
    `Use repository skill ${handoff.skill} for ${handoff.point}. Read ${handoff.instructions}.`,
    `Save its prepared draft to ${handoff.file}, then run ${handoff.record}.`,
  ]
}

/**
 * What to ask the skills of the repository for each of the given points. Bindings that cannot be
 * read give none, because others tell that problem.
 */
export function repositoryHandoffs(
  scope: Scope,
  points: readonly string[],
  env: NodeJS.ProcessEnv,
  activity?: string,
): SkillHandoff[] {
  if (!points.length) return []
  let bindings: Binding[]
  try {
    bindings = resolveBindings(scope.root, scope.store)
  } catch {
    return [] // Configuration diagnostics handle unreadable bindings.
  }
  return points.flatMap(
    (point) =>
      skillHandoffFor(
        scope,
        bindings.find((binding) => binding.point === point),
        env,
        activity,
      ) ?? [],
  )
}

/** The last draft that was recorded for it, which can be older than its file. */
export function recordedPreparation(scope: Scope, handoff: SkillHandoff): Preparation | undefined {
  const event = [...readRun(scope.store, scope.run.id)]
    .reverse()
    .find(
      (event) =>
        event.type === 'integration.prepared' &&
        event.preparation.file === handoff.file &&
        event.preparation.skill === handoff.skill &&
        event.preparation.point === handoff.point,
    )
  return event?.type === 'integration.prepared' ? event.preparation : undefined
}

/** The draft when it is still as it was recorded, or how to prepare it. */
export function preparationLines(scope: Scope, handoff: SkillHandoff): string[] {
  const prepared = recordedPreparation(scope, handoff)
  const draft = prepared ? draftText(scope, prepared.file) : null
  return prepared && draft && sha256(draft) === prepared.hash
    ? [`${prepared.point}: ${prepared.evidence} ${prepared.skill}. Draft: ${prepared.file}.`]
    : handoffLines(handoff)
}
