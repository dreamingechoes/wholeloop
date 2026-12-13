// A skill prepares a local artifact. Its recorded result never stands in for delivery or a read.
import { join } from 'node:path'
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import type { preparation, skillHandoff } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { sha256 } from '../install/files.js'
import { WORK_DIR } from '../plan/workspace.js'
import { repositoryFile } from '../rules/files.js'
import { repositorySkills } from '../rules/inventory.js'
import type { RunState } from '../state/project.js'
import { appendEvent, readRun, writeRunFile } from '../state/store.js'
import type { Binding } from './bindings.js'
import { resolveBindings } from './bindings.js'

export type SkillHandoff = Value<typeof skillHandoff>
export type Preparation = Value<typeof preparation>
type Scope = { root: string; store: string; run: Pick<RunState, 'id' | 'slug'> }
const USAGE = 'wl prepare <slug> <point> [--activity <name>] [--json]'
const ACTIVITY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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
    file: join(WORK_DIR, scope.run.slug, 'prepared', artifact),
    record: `wl prepare ${scope.run.slug} ${binding.point}${activity ? ` --activity ${activity}` : ''}`,
  }
}

export function handoffLines(handoff: SkillHandoff): string[] {
  return [
    `Use repository skill ${handoff.skill} for ${handoff.point}. Read ${handoff.instructions}.`,
    `Save its prepared draft to ${handoff.file}, then run ${handoff.record}.`,
  ]
}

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

export function preparationLines(scope: Scope, handoff: SkillHandoff): string[] {
  const prepared = recordedPreparation(scope, handoff)
  const draft = prepared ? repositoryFile(scope.root, prepared.file) : null
  return prepared && draft && sha256(draft) === prepared.hash
    ? [`${prepared.point}: ${prepared.evidence} ${prepared.skill}. Draft: ${prepared.file}.`]
    : handoffLines(handoff)
}

export const prepareCommand: Command = {
  summary: 'Hand preparation to a bound repository skill and record its local draft',
  usage: [USAGE],
  async run(args, io) {
    const {
      values,
      positionals: [slug, point, ...extra],
    } = parse(args, { activity: { type: 'string' }, json: { type: 'boolean' } }, USAGE, true)
    if (
      !slug ||
      !point ||
      extra.length ||
      (values.activity !== undefined && !ACTIVITY.test(values.activity))
    )
      throw usageError('Name the run, integration point and optional activity.', USAGE)
    const scope = loadRun(io, slug, USAGE)
    const binding = resolveBindings(scope.root, scope.store).find(
      (candidate) => candidate.point === point,
    )
    if (binding?.channel !== 'repository-skill')
      throw new CliError(
        `${point} has no repository skill binding.`,
        EXIT.refused,
        'run wl config show to inspect its channel.',
      )
    const handoff = skillHandoffFor(scope, binding, io.env, values.activity)
    if (!handoff)
      throw new CliError(
        `Repository skill ${binding.source} was not found.`,
        EXIT.refused,
        'run wl rules to find the repository skills.',
      )
    const draft = repositoryFile(scope.root, handoff.file)
    let prepared: Preparation | undefined
    if (draft?.trim()) {
      const hash = sha256(draft)
      const earlier = recordedPreparation(scope, handoff)
      prepared = {
        point,
        skill: handoff.skill,
        file: handoff.file,
        hash,
        evidence: 'prepared by repository skill',
      }
      if (earlier?.hash !== hash) {
        // The snapshot shows which draft was recorded even if the working file is edited later.
        writeRunFile(scope.store, scope.run.id, `prepared-${hash}.md`, draft)
        appendEvent(scope.store, scope.run.id, scope.root, {
          type: 'integration.prepared',
          preparation: prepared,
        })
      }
    }
    if (values.json)
      printJson(io, 'wholeloop/prepare@1', {
        run: scope.run.id,
        slug,
        handoff,
        ...(prepared ? { prepared } : {}),
      })
    else
      io.out(
        prepared
          ? `${point}: ${prepared.evidence} ${prepared.skill}. Draft: ${prepared.file}.`
          : handoffLines(handoff).join('\n'),
      )
    return EXIT.ok
  },
}
