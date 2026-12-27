// Reads what a released change did, and records what was decided about it.
import { askAgainst, showCase } from '../against/ask.js'
import { learnEvidence } from '../against/evidence.js'
import { caseRead } from '../against/next.js'
import { skillInvoker } from '../agent/skill.js'
import { boardStandingOf } from '../board/standing.js'
import { loadRun, requireOneRelease } from '../build/context.js'
import { chainOn } from '../check/chosen.js'
import { hostFor } from '../hosts/index.js'
import { readOutcome } from '../outcome/document.js'
import { decisionFingerprint } from '../person/decision-state.js'
import { heardReply, requireReply } from '../person/heard.js'
import { planFile } from '../plan/document.js'
import { initiativeComplete, lastRolloutSlice, missingSlices } from '../plan/initiative.js'
import { errorObservation, readErrors } from '../product-errors/read.js'
import { errorsForDecision } from '../product-errors/shown.js'
import { awaitDeployment } from '../release/deployment.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { learnCheckpoint } from './checkpoint.js'
import { checkpointPlan, checkpointProgress } from './checkpoints.js'
import { planAfter, prepareFlagRemoval, rolloutReachedFull } from './follow-up.js'
import type { CheckpointDecision } from './impact.js'
import { metricRequest, readOnlyMetrics } from './metric-only.js'
import { DECISIONS, type FINAL, type LearnOptions, REHEARSAL_USAGE, USAGE } from './options.js'
import { pendingSuccessChecks, requireSuccessChecks } from './person-checks.js'
import { readEvidence } from './read-evidence.js'
import { rehearseSuccess } from './rehearse.js'
import { type Learned, learnedJson, learnedText } from './report.js'
import { completeSlice } from './slice-completed.js'

/** The released change to read, or why it cannot be read yet. */
function openReleased(slug: string | undefined, values: LearnOptions, io: Io) {
  const loaded = loadRun(io, slug, USAGE, { allowOutside: true })
  const context = { ...loaded, run: readOutcome(loaded, io) }
  const { root, store, run } = context
  requireOneRelease(run, 'wl learn')
  const released =
    run.phase === 'released' ||
    run.phase === 'learned' ||
    (run.kind === 'initiative' && initiativeComplete(run, listRuns(store, { repo: root })))
  if (values.baseline && (released || run.merge) && !run.outside)
    throw new CliError(
      'A baseline is read before the change merges.',
      EXIT.refused,
      `read the current values with wl learn ${run.slug}.`,
    )
  if (!values.baseline && !released && run.scopeOf)
    throw new CliError(
      `${run.slug} is measured after every slice of it merges. ${missingSlices(run, listRuns(store, { repo: root }))}`,
      EXIT.refused,
      'record the merges of its slices.',
    )
  if (!values.baseline && !released)
    throw new CliError(
      `${run.slug} is not released yet.`,
      EXIT.refused,
      run.pr
        ? `wl release ${run.slug}, once the ${hostFor(root, io.env, run.pr.url).change} is merged.`
        : `wl pr ${run.slug}`,
    )
  return context
}

/** The case against a decision, from what is recorded about the change. */
async function readAgainst(
  context: ReturnType<typeof openReleased>,
  spec: string,
  against: (typeof FINAL)[number],
  io: Io,
  json: boolean,
) {
  const { store, root, run } = context
  const all = listRuns(store, { repo: root })
  const progress = checkpointProgress(store, run, all)
  const evidence = learnEvidence(
    run,
    readRun(store, run.id),
    spec,
    progress?.history,
    checkpointPlan(store, run).days,
  )
  if (!evidence)
    throw new CliError(
      `Nothing was read about ${run.slug} since its release.`,
      EXIT.refused,
      `run wl learn ${run.slug} first. The case can only use what is recorded.`,
    )
  return showCase(run.slug, await askAgainst(context, against, evidence, io), json, io)
}

/** Reads the outcome of a change, or records a decision about it, also when the factory asks for it. */
export async function learn(
  slug: string | undefined,
  values: LearnOptions,
  io: Io,
  against?: (typeof FINAL)[number],
): Promise<number> {
  const decision = values.decision
  const request = metricRequest(values)
  if (values.rehearse) {
    if (decision !== undefined || values.note !== undefined || values['no-wait'])
      throw usageError('Rehearsal takes no learn decision, note or --no-wait.', REHEARSAL_USAGE)
    const { root, store, run } = loadRun(io, slug, REHEARSAL_USAGE)
    return rehearseSuccess(io, root, store, run, Boolean(values.json))
  }
  if (decision !== undefined && !(DECISIONS as readonly string[]).includes(decision))
    throw usageError(`The decision must be one of ${DECISIONS.join(', ')}.`, USAGE)
  const context = openReleased(slug, values, io)
  const { root, store, run } = context
  if (request.metricOnly) return readOnlyMetrics(context, values, request, io)
  const runs = run.partOf ? listRuns(store, { repo: root }) : []
  const rolloutOwner = lastRolloutSlice(run, runs)
  if (rolloutOwner && (decision || against))
    throw new CliError(
      `The learn decision belongs to ${rolloutOwner.slug} after rollout.`,
      EXIT.refused,
      `run wl learn ${run.slug} to finish this slice.`,
    )
  const spec = readRunFile(store, run.id, planFile(run)) ?? ''
  if (against) return readAgainst(context, spec, against, io, Boolean(values.json))
  const pendingChecks = pendingSuccessChecks(spec, run)
  if (decision && !rolloutOwner) requireSuccessChecks(pendingChecks, values.note)
  const scheduled = rolloutOwner
    ? null
    : learnCheckpoint(context, io, decision as CheckpointDecision | undefined, values)
  if (scheduled !== null) return scheduled
  if (decision === 'continue')
    throw usageError('Continue needs another scheduled checkpoint.', USAGE)
  if (decision === 'keep' && run.rollout && !rolloutReachedFull(run))
    throw new CliError(
      'Keeping this flagged change needs a verified step at full exposure.',
      EXIT.refused,
      `review the recorded rollout with wl rollout ${run.slug}.`,
    )
  // Checked before the deployment wait and the checks, so a refusal costs nothing (#275).
  const history = readRun(store, run.id)
  const hearing = decision ? requireReply(history, root, io) : null
  const heard = hearing?.heard
  const reply = hearing?.reply ?? heardReply(history, root, io)
  const { learned } = run
  const replaces = decision && learned ? { decision: learned.decision, note: learned.note } : null
  const deployment =
    run.merge && !values['no-wait']
      ? await awaitDeployment(
          io,
          root,
          run.merge.commit,
          run.pr?.url,
          run.slug,
          Boolean(values.json),
          run.merge.at,
        )
      : null
  if (rolloutOwner) return completeSlice(context, rolloutOwner, io, Boolean(values.json))
  const reading = { env: io.env, period: 'learn' }
  const evidence = await readEvidence(context, spec, history, reply, io)
  const { metrics, success, impact, observation, changed } = evidence
  // Keep the new question in the record even when the decision cannot be taken yet.
  if (!decision || (heard === 'yes' && changed)) {
    appendEvent(store, run.id, root, {
      type: 'learn.checked',
      observation,
      ...evidence.inputs,
    })
    if (decision && changed)
      throw new CliError(
        `The state changed: ${changed}.`,
        EXIT.refused,
        `show the updated evidence from wl learn ${run.slug} to the person and ask for their decision again.`,
      )
  }
  const errors = decision
    ? await errorsForDecision(context, reading, { heard, reply, show: `wl learn ${run.slug}` })
    : await readErrors(context, reading)
  if (decision)
    appendEvent(store, run.id, root, {
      type: 'learn.recorded',
      decision: decision as Exclude<CheckpointDecision, 'continue'>,
      ...(values.note ? { note: values.note } : {}),
      success,
      ...(metrics.length ? { impact } : {}),
      decisionState: decisionFingerprint([...observation, ...errorObservation(errors)]),
      ...(deployment ? { deployment } : {}),
      ...(heard ? { heard } : {}),
      ...caseRead(run),
      ...(reply ? { replyAt: reply.at } : {}),
    })
  const followUp =
    decision === 'keep'
      ? await prepareFlagRemoval(context, io.env)
      : !decision && run.learned?.decision === 'keep' && run.flagRemoval
        ? await prepareFlagRemoval(context, io.env, true)
        : undefined
  const follow =
    (decision === 'iterate' || decision === 'remove') && chainOn(root)
      ? planAfter(run, decision, skillInvoker(io.env, root))
      : undefined
  const answer: Learned = {
    ...{ io, context, runs, values, decision, evidence, heard, replaces, pendingChecks },
    ...{ deployment, errors, followUp, follow, board: boardStandingOf(context) },
  }
  if (values.json) learnedJson(answer)
  else learnedText(answer)
  return EXIT.ok
}
