// Where the plan of a change comes from: a slice, a goal, a released change, a lesson, a problem or a brief.
// Everything here only reads, and refuses before the plan has a folder or a record.
import { existsSync, readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { type SkillInvoker, skillInvoker } from '../agent/skill.js'
import { requireActiveRun } from '../build/context.js'
import type { maintenanceOrigin } from '../contracts/maintenance.js'
import type { trackerItem } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import type { signalOrigin } from '../contracts/signals.js'
import { type BriefOrigin, briefOrigin } from '../discover/from-brief.js'
import { type FramedProblem, framedProblem } from '../frame/plan-from.js'
import { startAttempt } from '../goal/brief.js'
import { pickGuide } from '../guides/give.js'
import { followLessons } from '../learn/adopted.js'
import type { ImpactRow } from '../learn/impact.js'
import { withLessonFiles } from '../learn/lesson-file.js'
import type { Lesson } from '../learn/lessons.js'
import { ask } from '../policy/policy.js'
import { repairFrom } from '../product-errors/repair.js'
import { publishedIssue } from '../publication/reference.js'
import { flowOf, specGate } from '../run/clients.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { changedFiles } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import type { AdoptedLesson, AfterRun, Slice } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { findRun, listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { planTemplate } from '../templates/choice.js'
import { shownPath, specPath, workFolder } from '../workspace/paths.js'
import { planFile } from './document.js'
import { type SliceOf, sliceCommand, sliceRuns, waitingFor } from './initiative.js'
import { trackerIssueNumber } from './issue.js'
import { type KeptCheck, keptCandidates } from './kept.js'
import { isWorkType, typeProblem } from './naming.js'
import { hasPrd, PRD_DRAFT_HASH, slicePrd } from './prd.js'
import { bodyHash, parseSpec } from './spec.js'
import { START_USAGE, type StartValues } from './start-args.js'
import { originRun, requireFreeSlug } from './start-shared.js'

/** What the factory knows of the work that it takes, which nobody types. */
export interface Source {
  flow?: RunState['flow']
  tracker?: Value<typeof trackerItem>
  integrationBase?: string
  requeuedFrom?: RunState['requeuedFrom']
  chosen?: string
  /** Runs that the code host says are merged, before anybody recorded the release. */
  merged?: readonly string[]
  /** The task has no criteria, and the plan proposes them. */
  proposes?: boolean
  sliceSlug?: string
  maintenance?: Value<typeof maintenanceOrigin>
  signal?: Value<typeof signalOrigin>
  /** The policy that starts an attempt of a goal. */
  goalPolicy?: string
}

interface Asked {
  root: string
  store: string
  slug: string
  values: StartValues
  source: Source
}

export type Origins = ReturnType<typeof originsOf>

/**
 * Everything that a plan takes from earlier work, read and checked. Refuses here, before anything
 * exists, so that a wrong option leaves nothing to clean.
 */
export function originsOf(asked: Asked, io: Io) {
  const { root, store, slug, values, source } = asked
  requireFreeSlug(store, root, slug)
  const aim = values.for === undefined ? null : startAttempt({ root, store }, values.for, io)
  const slice =
    values.in === undefined
      ? null
      : sliceToStart(
          store,
          root,
          values.in,
          source.sliceSlug ?? slug,
          source.integrationBase,
          source.requeuedFrom?.run,
          source.merged,
        )
  const prd = slice ? approvedSlicePrd(store, slice.initiative, slice.slice) : null
  if (slice && values.type !== undefined && values.type !== slice.slice.type)
    throw usageError(
      `${values.in} lists ${slug} as ${slice.slice.type}: drop --type or use --type ${slice.slice.type}.`,
      START_USAGE,
    )
  // A lesson becomes a line of the repository's guidance, which is documentation (#117).
  const workType =
    values.type ??
    slice?.slice.type ??
    (values.lesson !== undefined ? 'docs' : values.error !== undefined ? 'fix' : 'feat')
  if (!isWorkType(workType)) throw usageError(typeProblem(workType) ?? '', START_USAGE)
  if (values.lesson !== undefined && workType !== 'docs')
    throw usageError(
      'A lesson run changes the repository guidance, so its type is docs: drop --type or use --type docs.',
      START_USAGE,
    )
  const issue = source.tracker
    ? (trackerIssueNumber(root, io.env, source.tracker) ?? parseIssue(source.tracker.id))
    : values.issue === undefined
      ? publishedIssue(slice?.initiative, slice?.slice.slug)
      : parseIssue(values.issue)
  if (values.issue !== undefined && issue === null)
    throw usageError('The issue must be a positive number, such as --issue 42.', START_USAGE)
  const file = specPath(root, slug)
  // A silent suffix would hide the clash, so an existing name is the person's call.
  const folder = shownPath(io.cwd, dirname(file))
  if (existsSync(dirname(file)))
    throw new CliError(
      `A spec named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  return { aim, slice, prd, workType, issue, file, ...historyOf(asked, slice, io) }
}

/** What earlier work says to this plan: what was released, found, learned and kept. */
function historyOf(
  { root, store, values, source }: Asked,
  slice: ReturnType<typeof sliceToStart> | null,
  io: Io,
) {
  const released = values.after === undefined ? null : releasedRun(store, root, values.after)
  const repairs =
    released && values.error !== undefined
      ? repairFrom({ root, store, run: released }, values.error, io)
      : null
  // A fix cannot wait for a decision, but one that asked for more work is still answered by it.
  const earlier =
    released && (!repairs || sentBack(released))
      ? earlierRun(released, skillInvoker(io.env, root))
      : null
  const origin = values.from === undefined ? null : originRun(store, root, values.from)
  // A slice inherits the problem or brief its initiative was planned from (#244, #256).
  const inherited = slice?.initiative.from ? findRun(store, root, slice.initiative.from.slug) : null
  const fromRun =
    origin ?? (inherited?.kind === 'problem' || inherited?.kind === 'question' ? inherited : null)
  const framed: FramedProblem | null =
    fromRun?.kind === 'problem' ? framedProblem(store, fromRun) : null
  const brief: BriefOrigin | null =
    fromRun?.kind === 'question' ? briefOrigin(store, fromRun) : null
  const here = listRuns(store, { repo: root })
  const lessons = followLessons(here).current
  const { kept, replaced } = keptChecks(store, root, here)
  const adopted =
    values.lesson === undefined
      ? null
      : currentLesson(withLessonFiles(root, io.env, lessons), values.lesson)
  const template = planTemplate(root, io.env, 'spec')
  // Read before anything is created, because an angle that cannot be used has to be corrected first.
  const flow = source.flow ?? flowOf(root, store)
  const gate = specGate(root, store, io.env, flow)
  const picked = io.unattended
    ? null
    : pickGuide({ root, store, env: io.env }, 'plan', { given: values.guide })
  return {
    repairs,
    earlier,
    origin,
    fromRun,
    framed,
    brief,
    here,
    lessons,
    kept,
    replaced,
    adopted,
    template,
    flow,
    gate,
    picked,
  }
}

/** The checks earlier released work kept in its folder, with what it delivered and changed. */
function keptChecks(store: string, root: string, runs: readonly RunState[]) {
  const files = (slug: string) => {
    const dir = workFolder(root, slug)
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
  }
  const specification = (run: RunState) => readRunFile(store, run.id, planFile(run)) ?? ''
  const merges = new Map<string, string[] | null>()
  const changed = (run: RunState) => {
    const commit = run.merge?.commit
    if (!commit) return null
    if (!merges.has(commit)) merges.set(commit, changedFiles(root, commit))
    return merges.get(commit) ?? null
  }
  const { candidates, replaced } = keptCandidates(runs, files, { changed, specification })
  const kept: KeptCheck[] = candidates.map(({ run, kept }) => ({
    slug: run.slug,
    title: parseSpec(specification(run)).title || run.slug,
    changed: changed(run),
    kept,
  }))
  return { kept, replaced }
}

/**
 * The slice a plan starts (#138). The slices it needs must be merged first: a slice built on
 * unmerged work would review and release changes that are not there yet. Which ones it needs is
 * the initiative's to say (#159); by default the one before it.
 */
function sliceToStart(
  store: string,
  root: string,
  name: string,
  slug: string,
  integrationBase?: string,
  requeuedFrom?: string,
  merged: readonly string[] = [],
): { initiative: RunState; slice: Slice; position: SliceOf } {
  const initiative = findRun(store, root, name)
  if (initiative?.kind !== 'initiative')
    throw noRunNamed(name, {
      what: 'initiative *',
      next: 'check the name with wl status, or plan without --in.',
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'initiative'),
    })
  requireActiveRun(initiative)
  if (initiative.scopeOf)
    throw new CliError(
      `${name} is a scope of ${initiative.scopeOf.slug}, which its slices belong to.`,
      EXIT.refused,
      `use --in ${initiative.scopeOf.slug}.`,
    )
  if (!initiative.slices)
    throw new CliError(
      `${name} is not approved yet.`,
      EXIT.refused,
      `ask the person to approve the initiative, then run wl plan approve ${name}.`,
    )
  const runs = listRuns(store, { repo: root })
  const slices = sliceRuns(initiative, runs)
  const index = slices.findIndex((item) => item.slice.slug === slug)
  const slice = slices[index]?.slice
  if (!slice)
    throw new CliError(
      `${slug} is not a slice of ${name}. Its slices are ${slices.map((item) => item.slice.slug).join(', ')}.`,
      EXIT.refused,
      'plan one of those slices, or change the initiative and approve it again.',
    )
  const existing = slices[index]?.run
  if (existing?.scopeOf)
    throw new CliError(
      `${existing.slug} was dropped, and ${slug} with it.`,
      EXIT.refused,
      `move the slice to another scope of ${name}, then run wl plan approve ${name}.`,
    )
  if (requeuedFrom && existing && existing.id !== requeuedFrom)
    ask(
      `Slice ${slug} already belongs to ${existing.slug}. Review the initiative and tracker item.`,
    )
  // Only the slices this one needs: absent "after", the one before it, as slices first were (#159).
  const [waiting] = waitingFor(initiative, slices, index, (run) =>
    Boolean(
      run.merge ||
        merged.includes(run.id) ||
        (integrationBase && run.integrated?.branch === integrationBase),
    ),
  )
  if (waiting)
    throw new CliError(
      `${waiting.slice.slug} is not merged yet, and ${slug} comes after it.`,
      EXIT.refused,
      waiting.run?.phase === 'dropped'
        ? `change the dependency on the dropped slice, then run wl plan approve ${name}.`
        : waiting.run
          ? `finish ${waiting.slice.slug} first; wl next shows its next step.`
          : sliceCommand(name, waiting.slice),
    )
  return {
    initiative,
    slice,
    position: {
      initiative: name,
      ...(slice.scope ? { scope: slice.scope } : {}),
      position: index + 1,
      of: slices.length,
      delivers: slice.delivers,
    },
  }
}

/** Use the approved snapshot. Edits to the working file are still waiting for a decision. */
function approvedSlicePrd(store: string, initiative: RunState, slice: Slice) {
  const text = readRunFile(store, initiative.id, 'initiative.md')
  const spec = text === null ? null : parseSpec(text)
  if (!readRunFile(store, initiative.id, PRD_DRAFT_HASH) && !(spec && hasPrd(spec))) return null
  if (!spec || bodyHash(spec) !== initiative.specHash)
    throw new CliError(
      `The approved PRD for ${initiative.slug} could not be read.`,
      EXIT.refused,
      `restore and approve the PRD with wl plan approve ${initiative.slug}, then start the slice.`,
    )
  return slicePrd(spec, slice)
}

/**
 * The lesson a plan adopts (#117). Only a lesson wl reports now can be adopted, so the record holds
 * the evidence the person saw, never a pattern that stopped recurring or was mistyped.
 */
function currentLesson(lessons: readonly Lesson[], id: string): AdoptedLesson {
  const lesson = lessons.find((candidate) => candidate.id === id)
  if (!lesson)
    throw new CliError(
      `${id} is not a current lesson for this repository.`,
      EXIT.refused,
      'run wl lessons to see the current ones and their ids, or plan without --lesson.',
    )
  return {
    id: lesson.id,
    finding: lesson.finding,
    runs: lesson.runs,
    ...(lesson.file ? { file: lesson.file } : {}),
  }
}

function releasedRun(store: string, root: string, slug: string): RunState {
  const run = soundRun(store, root, slug)
  if (run) return run
  throw noRunNamed(slug, {
    what: 'run * to continue',
    next: 'check the slug with wl status, or plan without --after.',
    among: listRuns(store, { repo: root }).filter((run) => run.kind === 'change'),
  })
}

const sentBack = ({ learned }: RunState) =>
  learned?.decision === 'iterate' || learned?.decision === 'remove' ? learned.decision : null

/**
 * The released run a plan continues (#97). Only a change the person sent back can be continued:
 * linking to one they kept would claim a reason the record does not hold.
 */
function earlierRun(
  earlier: RunState,
  invoke: SkillInvoker,
): { after: AfterRun; note: string | null; impact?: ImpactRow[] } {
  const { slug } = earlier
  const decision = sentBack(earlier)
  if (!decision)
    throw new CliError(
      earlier.learned?.decision
        ? `${slug} was kept, so there is nothing to iterate on or remove.`
        : `${slug} has no decision recorded after release.`,
      EXIT.refused,
      earlier.learned?.decision
        ? 'plan the idea as new work, without --after.'
        : `run ${invoke('wl-learn', slug).command} first, or plan without --after.`,
    )
  return {
    after: { run: earlier.id, slug, decision },
    note: earlier.learned?.note ?? null,
    impact: earlier.checkpoints?.history.at(-1)?.impact ?? earlier.impact,
  }
}
