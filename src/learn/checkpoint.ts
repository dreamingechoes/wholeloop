// A checkpoint captures its table once, then records the person's decision against that evidence.

import { caseFirst, caseRead } from '../against/next.js'
import { skillInvoker } from '../agent/skill.js'
import { BOARD_NOTES, boardLines, boardNotes, boardStandingOf } from '../board/standing.js'
import type { loadRun } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/chosen.js'
import { personCheckLines } from '../confirm/evidence.js'
import { hostFor } from '../hosts/index.js'
import { metricOutput, readMetrics } from '../metrics/read.js'
import { checkpointObservation, decisionFingerprint } from '../person/decision-state.js'
import { heardReply, requireReply, UNHEARD_LINE } from '../person/heard.js'
import { inputState, priorInputs } from '../person/reply-inputs.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import { type ErrorView, errorObservation, readErrors } from '../product-errors/read.js'
import { errorsForDecision } from '../product-errors/shown.js'
import { errorLines } from '../product-errors/text.js'
import { awaitDeployment, deploymentLine } from '../release/deployment.js'
import { writeReleaseSection } from '../release/sections.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { followNext } from '../status/next.js'
import {
  checkpointAnchor,
  checkpointPlan,
  checkpointProgress,
  checkpointStanding,
  checkpointWindow,
} from './checkpoints.js'
import { planAfter, prepareFlagRemoval } from './follow-up.js'
import {
  CHECKPOINT_NOTES,
  type CheckpointDecision,
  checkpointLines,
  checkpointNotes,
  impactRows,
  notCompared,
  unreadLines,
} from './impact.js'
import { leftTaskLine } from './next-task.js'
import { pendingSuccessChecks, successCheckLines } from './person-checks.js'
import { openScopesLine } from './scope-standing.js'
import { checkSuccess, type SuccessCommandResults } from './success.js'

type Context = ReturnType<typeof loadRun>
type Options = { json?: boolean; note?: string; 'no-wait'?: boolean }
const TIMEOUT_MS = 10 * 60 * 1000

/**
 * Read or decide the next day of measuring, or null when this change has none, so that the caller
 * learns from it in one go.
 */
export function learnCheckpoint(
  context: Context,
  io: Io,
  decision: CheckpointDecision | undefined,
  options: Options,
): Promise<number> | null {
  const { store, run } = context
  const schedule = checkpointPlan(store, run)
  if (!schedule.days.length || (run.learned && !run.checkpoints?.history.length)) return null
  return runCheckpoint(context, io, decision, options, schedule)
}

async function runCheckpoint(
  context: Context,
  io: Io,
  decision: CheckpointDecision | undefined,
  options: Options,
  { days, plan, text }: ReturnType<typeof checkpointPlan>,
): Promise<number> {
  const { root, store, run } = context
  const pendingChecks = pendingSuccessChecks(text, run)
  const runs = listRuns(store, { repo: root })
  const now = io.clock?.now() ?? Date.now()
  const standing = checkpointProgress(store, run, runs, now)
  const anchor = checkpointAnchor(run, runs, Boolean(plan.rollout))
  const next = standing?.next
  const history = standing?.history ?? []
  const invoke = skillInvoker(io.env, root)
  const key = next ? `${anchor}:D+${next.day}` : ''

  const completed = run.learned ? history.at(-1) : undefined
  if (completed && decision === 'continue')
    throw new CliError(
      'The last checkpoint already has a final decision.',
      EXIT.refused,
      `read it with wl learn ${run.slug}.`,
    )
  if ((!next?.ready || !anchor) && !completed) {
    const message = checkpointStanding(standing) ?? 'All planned checkpoints are recorded.'
    if (decision)
      throw new CliError(
        message,
        EXIT.refused,
        standing?.waitingForExposure
          ? `run wl rollout ${run.slug} to read exposure.`
          : `run wl learn ${run.slug} when the checkpoint is due.`,
      )
    const errors = await readErrors(context, { env: io.env, period: 'learn' })
    if (options.json)
      printJson(io, 'wholeloop/learn@1', {
        host: hostFor(root, io.env, run.pr?.url).id,
        run: run.id,
        slug: run.slug,
        success: [],
        decision: null,
        note: null,
        ...(standing ? { checkpoints: standing } : {}),
        ...(errors ? { errors: errors.report } : {}),
      })
    else io.out([message, ...errorLines(errors?.report, run.slug)].join('\n'))
    return EXIT.ok
  }

  let checkpoint =
    completed ?? history.find(({ day, anchor: from }) => day === next?.day && from === anchor)
  const continuing = decision === 'continue'
  const canContinue = Boolean(next && days.some((day) => day > next.day))
  let metrics: Awaited<ReturnType<typeof readMetrics>> = []
  let heard: ReturnType<typeof requireReply>['heard'] | null = null
  const events = readRun(store, run.id)
  const recordedDistance = [...events]
    .reverse()
    .findIndex(
      (event) =>
        event.type === 'learn.checkpoint' &&
        event.checkpoint.anchor === anchor &&
        event.checkpoint.day === next?.day,
    )
  const changedReading =
    checkpoint?.decision === null &&
    recordedDistance > 0 &&
    events
      .slice(events.length - recordedDistance)
      .some(
        (event) =>
          event.type === 'criterion.confirmed' ||
          ((event.type === 'metric.read' || event.type === 'metric.tool-read') &&
            event.period === key),
      )
  let deployment: Awaited<ReturnType<typeof awaitDeployment>> | null = null
  let errors: ErrorView | null = null
  const reading = { env: io.env, period: key || 'learn' }
  if (
    (!checkpoint || changedReading || (!decision && checkpoint.decision === null)) &&
    next?.ready &&
    anchor
  ) {
    if (run.merge && !options['no-wait'])
      deployment = await awaitDeployment(
        io,
        root,
        run.merge.commit,
        run.pr?.url,
        run.slug,
        Boolean(options.json),
        run.merge.at,
      )
    const window = checkpointWindow(anchor, next, history)
    metrics = await readMetrics(context, {
      when: 'current',
      period: key,
      window,
      cwd: root,
      io,
    })
    const parent = run.partOf
      ? readPrdFields(parseSpec(readRunFile(store, run.partOf.run, 'initiative.md') ?? '').sections)
          .metrics
      : []
    const commandResults: SuccessCommandResults = new Map()
    const checks = { cwd: root, env: io.env, timeoutMs: TIMEOUT_MS, commandResults }
    const success = await checkSuccess(text, {
      ...checks,
      metrics,
      confirmations: run.confirmations,
    })
    const measurements = [...parent, ...plan.metrics]
    const before = checkpoint && checkpointObservation(checkpoint)
    const anchorEvent =
      recordedDistance >= 0 ? events[events.length - 1 - recordedDistance] : undefined
    const reply = heardReply(events, root, io)
    const prior = priorInputs(events, anchorEvent, reply, metrics, run.confirmations, key)
    checkpoint = {
      day: next.day,
      due: next.due,
      anchor,
      window,
      impact: impactRows(metrics, measurements),
      success,
      recordedAt: new Date(now).toISOString(),
      decision: null,
      note: null,
    }
    const adjusted = prior.adjusted
      ? checkpointObservation({
          ...checkpoint,
          impact: impactRows(prior.metrics, measurements),
          success: await checkSuccess(text, {
            ...checks,
            metrics: prior.metrics,
            confirmations: prior.confirmations,
          }),
        })
      : undefined
    appendEvent(store, run.id, root, {
      type: 'learn.checkpoint',
      checkpoint,
      ...inputState(reply, before, adjusted),
    })
  }
  if (checkpoint && decision && (completed || recordedDistance >= 0)) {
    if (continuing && !canContinue)
      throw new CliError(
        'This is the last checkpoint.',
        EXIT.refused,
        'ask the person whether to keep, iterate or remove.',
      )
    const hearing = requireReply(readRun(store, run.id), root, io)
    heard = hearing.heard
    const reply = hearing.reply
    errors = await errorsForDecision(context, reading, {
      heard,
      reply,
      show: `wl learn ${run.slug}`,
    })
    const decisionState = decisionFingerprint([
      ...checkpointObservation(checkpoint),
      ...errorObservation(errors),
    ])
    checkpoint = { ...checkpoint, decision, note: options.note ?? null }
    appendEvent(store, run.id, root, {
      type: 'learn.checkpoint',
      checkpoint,
      ...caseRead(run),
      decisionState,
      ...(reply ? { replyAt: reply.at } : {}),
    })
    if (!continuing)
      appendEvent(store, run.id, root, {
        type: 'learn.recorded',
        decision,
        note: options.note,
        success: checkpoint.success,
        heard,
        ...caseRead(run),
        decisionState,
        ...(reply ? { replyAt: reply.at } : {}),
      })
  }
  if (!checkpoint)
    throw new CliError(
      'The checkpoint is no longer due.',
      EXIT.refused,
      `read the current checkpoint with wl learn ${run.slug}.`,
    )
  if (!decision && !checkpoint.decision) errors = await readErrors(context, reading)
  const final =
    checkpoint.decision && checkpoint.decision !== 'continue' ? checkpoint.decision : null
  const rerun = listRuns(store, { repo: root })
  const actual = rerun.find(({ id }) => id === run.id) ?? run
  const progress = checkpointProgress(store, actual, rerun, now)
  writeReleaseSection(
    store,
    run.id,
    parseSpec(text).title || run.slug,
    CHECKPOINT_NOTES,
    checkpointNotes(progress?.history ?? [checkpoint]),
  )
  writeReleaseSection(store, run.id, run.slug, BOARD_NOTES, boardNotes(run.board))
  const board = boardStandingOf({ ...context, run: actual })
  const followUp =
    final !== 'keep'
      ? undefined
      : decision === 'keep'
        ? await prepareFlagRemoval(context, io.env)
        : actual.flagRemoval
          ? await prepareFlagRemoval({ ...context, run: actual }, io.env, true)
          : undefined
  const follow = final && final !== 'keep' && chainOn(root) ? planAfter(run, final, invoke) : null
  if (options.json)
    printJson(io, 'wholeloop/learn@1', {
      host: hostFor(root, io.env, run.pr?.url).id,
      run: run.id,
      slug: run.slug,
      success: checkpoint.success,
      decision: checkpoint.decision,
      note: checkpoint.note,
      ...metricOutput(metrics),
      ...(run.confirmations ? { confirmations: run.confirmations } : {}),
      ...(pendingChecks.length ? { pendingChecks } : {}),
      ...(progress ? { checkpoints: progress } : {}),
      ...(final && notCompared(checkpoint.impact).length
        ? { notCompared: notCompared(checkpoint.impact) }
        : {}),
      ...(followUp ? { followUp } : {}),
      ...(follow ? { follow } : {}),
      ...(heard ? { heard } : {}),
      ...(board ? { board } : {}),
      ...(errors ? { errors: errors.report } : {}),
    })
  else
    io.out(
      [
        ...[...checkpointLines(checkpoint), ...unreadLines(metrics)],
        ...boardLines(board),
        ...(!decision || errors?.unseen.length ? errorLines(errors?.report, run.slug) : []),
        ...personCheckLines(run.confirmations),
        ...formatCriteria(checkpoint.success),
        ...successCheckLines(pendingChecks),
        ...(deployment?.state === 'failed' || deployment?.state === 'unknown'
          ? [deploymentLine(deployment)]
          : []),
        ...checkpoint.impact
          .filter(({ state, channel }) => state === 'unavailable' && channel === 'person')
          .map(
            ({ metric }) =>
              `Ask the person for ${metric}, then run wl learn ${run.slug} --metric ${metric} --value "<reading>".`,
          ),
        ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
        ...(final ? leftTaskLine(run, decision) : []),
        ...(final && decision ? openScopesLine(store, root, run) : []),
        ...(followUp
          ? [
              `Flag removal proposal: ${followUp.file} (${followUp.evidence}).`,
              ...(followUp.detail ? [followUp.detail] : []),
            ]
          : []),
        ...(follow
          ? [`Next: plan it now with ${follow.command}, in this turn, up to its approval.`]
          : final && run.partOf
            ? [followNext(chainOn(root))]
            : checkpoint.decision === 'continue'
              ? [checkpointStanding(progress) ?? 'All checkpoints are recorded.']
              : checkpoint.decision === null
                ? [
                    `Next: ${caseFirst(root, store, run, ['keep', 'iterate', 'remove'])}ask the person for ${canContinue ? 'continue, keep, iterate or remove' : 'keep, iterate or remove'}, then record the decision with wl learn ${run.slug} --decision <decision> --note "<why>".`,
                  ]
                : []),
      ].join('\n'),
    )
  return EXIT.ok
}
