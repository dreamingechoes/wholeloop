// A run while it is taken forward: what stays the same from one step to the next, what one turn leaves for
// the next, and the only ways to read it again, to record in it and to end it.
import { loadRun, type RunContext, requireActiveRun } from '../build/context.js'
import type { headlessReport } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { modelCosts } from '../cost/models.js'
import { forecastResults } from '../cost/outlook.js'
import { approvalFor } from '../plan/budget.js'
import { planFile, readyText } from '../plan/standing.js'
import { type Policy, policySummary } from '../policy/policy.js'
import { systemClock } from '../shared/clock.js'
import type { ClientSession, NewEvent, RunEvent } from '../state/events.js'
import type { RunState } from '../state/run-state.js'
import { appendEvent, readRun } from '../state/store.js'
import { shownPath } from '../workspace/paths.js'
import type { runPlan } from './angles.js'
import { buildChoice, type choicesFor, type ModelStep } from './choice.js'
import type { Correction } from './correction.js'
import { buildLevel } from './escalation.js'
import type { RunStep } from './guard.js'
import { recordedHistory } from './history.js'
import type { PhaseIo } from './phase-lines.js'
import { untilSolved } from './project-problem.js'
import { asksForSpec } from './reply.js'
import { reviewSummaryOf } from './review.js'
import { endpoint } from './stage.js'
import type { Stop } from './stops.js'
import type { Reply } from './turn-request.js'

export const USAGE =
  'wl run <slug> [--flow light|full] [--reply "<answer>"] [--client <id>] [--model <id>] [--guide <name>] [--json]'

export type HeadlessReport = Value<typeof headlessReport>

export interface Options {
  client?: string
  model?: string
  /** The guide of its steps, whatever the settings say. */
  guide?: string
  reply?: string
  share?: { tokens: number; seconds: number }
  person?: boolean
  /**
   * Stay until the checks of the host end. The factory looks again at its next pass instead, except
   * with an integration branch, where the next item needs this one.
   */
  waits?: boolean
  /** The id of an answer wl answer recorded from the person's own terminal. */
  answer?: string
}

/** What stays the same until the run stops. */
export interface Drive {
  slug: string
  root: string
  store: string
  io: PhaseIo
  options: Options
  /** The policy that the run started with. Another one ends it. */
  grant: Policy
  /** The run and its record as they were when it started. */
  run: RunState
  events: readonly RunEvent[]
  /** Its review comes before the commit, because its build has a minimum. */
  gated: boolean
  reviewing: boolean
  /** Read once, so a setting changed in the middle of a run cannot move its build. */
  escalate: boolean
  choices: ReturnType<typeof choicesFor>
  /** The clients that the run can need, for the test of what an isolated turn reaches. */
  clients: string[]
  /** The angles that read its build, or null when none do. */
  plan: ReturnType<typeof runPlan> | null
  planFor(
    change?: { base: string; paths?: readonly string[] },
    gate?: RunState['gate'],
  ): ReturnType<typeof runPlan>
}

/** What a turn leaves for the next one. */
export interface Talk {
  session?: ClientSession
  /** The step that the session is about. */
  about?: RunStep
  /** What the next turn is told that went wrong in the last one, which each step gets once. */
  correction?: Correction
  corrected?: RunStep
  refusedReads: number
  /** The step where the client stopped working once. */
  silent?: RunStep
  /** The words of the person settled the criteria, and one more turn approves the spec. */
  approving: boolean
  reply?: Reply
  /** Until when the checks of the host are waited for. */
  hostUntil?: number
}

/** What a step runs with now. A build follows the level of its task. */
export const choiceOf = (
  { choices: { steps } }: Pick<Drive, 'choices'>,
  step: ModelStep,
  run: RunState,
) => (step === 'build' ? buildChoice(steps, buildLevel(run)) : steps[step])

/** An attempt of a goal that brought no gain ends in its own turn, and that is how the run ends too. */
export function lookup({ io, slug }: Pick<Drive, 'io' | 'slug'>): RunContext {
  const now = loadRun(io, slug, USAGE, { allowDropped: true })
  if (!now.run.goalOf) requireActiveRun(now.run)
  return now
}

/** Add an event to the run that is being led. */
export const record = (
  { store, run, root }: Pick<Drive, 'store' | 'run' | 'root'>,
  event: NewEvent,
) => appendEvent(store, run.id, root, event)

/**
 * The events of the run that is being led, as they are on disk now. A turn writes in them from its
 * own process, so ask again after each one.
 */
export const recorded = ({ store, run }: Pick<Drive, 'store' | 'run'>) => readRun(store, run.id)

/** The clock of this run, which a trial can move. */
export const clockOf = ({ io }: Pick<Drive, 'io'>) => io.clock ?? systemClock

/** What the person is asked to approve, as wl plan check shows it. */
function shownSpec(
  context: RunContext,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Pick<HeadlessReport, 'approve'> {
  const text = readyText(context)
  if (text === null) return {}
  const file = shownPath(cwd, planFile(context.root, context.run))
  return { approve: approvalFor(context, text, file, env) }
}

/** What the run did until now and why it stops here, for the person and for the factory. */
export function report(
  { io, choices: { client, model, steps } }: Pick<Drive, 'io' | 'choices'>,
  context: RunContext,
  outcome: Stop,
): HeadlessReport {
  const { run, root, store } = context
  const warning = policySummary(store, root).warning
  const turns = run.headless?.turns ?? []
  const history = recordedHistory(run)
  const models = modelCosts(turns)
  const forecasts = forecastResults(readRun(store, run.id))
  const review = reviewSummaryOf(run)
  return {
    run: run.id,
    slug: run.slug,
    endpoint: endpoint(run),
    started: run.headless?.started ?? new Date().toISOString(),
    client,
    model,
    steps,
    ...(run.difficulty ? { difficulty: run.difficulty } : {}),
    ...(run.headless?.movedUp ? { movedUp: run.headless.movedUp } : {}),
    turns,
    ...(history.length ? { history } : {}),
    ...(models.length ? { models } : {}),
    ...(forecasts.length ? { forecasts } : {}),
    ...(run.planReviews?.reviews.length ? { planReviews: run.planReviews } : {}),
    ...(review ? { review } : {}),
    stop: outcome,
    ...(asksForSpec(outcome) ? shownSpec(context, io.cwd, io.env) : {}),
    decisions: run.policyDecisions ?? [],
    pullRequest: run.pr?.url ?? null,
    ...(warning ? { warning } : {}),
  }
}

/** Ends the run here, and records why. */
export function finish(drive: Drive, found: Stop): HeadlessReport {
  const outcome = untilSolved(found, {
    slug: drive.slug,
    events: recorded(drive),
    now: clockOf(drive).now(),
  })
  record(drive, { type: 'headless.stopped', stop: outcome })
  return report(drive, lookup(drive), outcome)
}
