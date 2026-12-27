// Reads what a released change did, and records what was decided about it.
import { askAgainst, showCase } from '../against/ask.js'
import { learnEvidence } from '../against/evidence.js'
import { caseFirst, caseRead } from '../against/next.js'
import { skillInvoker } from '../agent/skill.js'
import { boardLines, boardStandingOf } from '../board/standing.js'
import { loadRun, requireOneRelease } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/config.js'
import { personCheckLines } from '../confirm/evidence.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput, readMetrics } from '../metrics/read.js'
import { readOutcome } from '../outcome/document.js'
import { startOutcome } from '../outcome/start.js'
import {
  decisionFingerprint,
  learnObservation,
  observationChange,
} from '../person/decision-state.js'
import { heardReply, requireReply, UNHEARD_LINE } from '../person/heard.js'
import { inputState, priorInputs } from '../person/reply-inputs.js'
import { planFile } from '../plan/document.js'
import {
  initiativeComplete,
  lastRolloutSlice,
  missingSlices,
  ownerOf,
  sliceLine,
  sliceOf,
  sliceRuns,
} from '../plan/initiative.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import { errorObservation, readErrors } from '../product-errors/read.js'
import { errorsForDecision } from '../product-errors/shown.js'
import { errorLines } from '../product-errors/text.js'
import { awaitDeployment, deploymentLine } from '../release/deployment.js'
import { rolloutPersonPeriod } from '../rollout/state.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { followNext } from '../status/next.js'
import { learnCheckpoint } from './checkpoint.js'
import { activeWindow, checkpointPlan, checkpointProgress, pastWindow } from './checkpoints.js'
import { planAfter, prepareFlagRemoval, rolloutReachedFull } from './follow-up.js'
import { type CheckpointDecision, impactRows, notCompared, notComparedLines } from './impact.js'
import { leftTaskLine, NEXT_USAGE, nextTaskCommand } from './next-task.js'
import { pendingSuccessChecks, requireSuccessChecks, successCheckLines } from './person-checks.js'
import { rehearseSuccess } from './rehearse.js'
import { openScopesLine } from './scope-standing.js'
import { checkSuccess, type SuccessCommandResults } from './success.js'

export const USAGE =
  'wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]'

export const REHEARSAL_USAGE = 'wl learn <slug> --rehearse [--json]'

export const METRIC_USAGE =
  'wl learn <slug> [--baseline] [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]'

export const AGAINST_USAGE = 'wl learn <slug> --against keep|iterate|remove [--json]'

const DECISIONS = ['continue', 'keep', 'iterate', 'remove'] as const

/** Continuing only waits for the next reading, so there is nothing to argue against. */
export const FINAL = ['keep', 'iterate', 'remove'] as const

const TIMEOUT_MS = 10 * 60 * 1000

export interface LearnOptions {
  decision?: string
  note?: string
  json?: boolean
  'no-wait'?: boolean
  rehearse?: boolean
  baseline?: boolean
  metric?: string
  value?: string
  redefine?: string
}

/** Reads the outcome of a change, or records a decision about it, also when the factory asks for it. */
export async function learn(
  slug: string | undefined,
  values: LearnOptions,
  io: Io,
  against?: (typeof FINAL)[number],
): Promise<number> {
  const decision = values.decision
  const declaration =
    values.metric && values.value !== undefined
      ? { metric: values.metric, value: values.value }
      : undefined
  const redefine =
    values.redefine && values.note?.trim()
      ? { metric: values.redefine, note: values.note.trim() }
      : undefined
  const metricOnly = values.baseline || declaration || redefine
  if ((values.metric !== undefined || values.value !== undefined) && !declaration)
    throw usageError('Give both --metric and --value.', METRIC_USAGE)
  if (values.redefine !== undefined && !redefine)
    throw usageError('Give the reason for changing a metric definition with --note.', METRIC_USAGE)
  if ((declaration && redefine) || (metricOnly && (decision !== undefined || values.rehearse)))
    throw usageError(
      'Run a metric reading separately from rehearsal or a learn decision.',
      METRIC_USAGE,
    )
  if (values.rehearse) {
    if (decision !== undefined || values.note !== undefined || values['no-wait'])
      throw usageError('Rehearsal takes no learn decision, note or --no-wait.', REHEARSAL_USAGE)
    const { root, store, run } = loadRun(io, slug, REHEARSAL_USAGE)
    return rehearseSuccess(io, root, store, run, Boolean(values.json))
  }
  if (decision !== undefined && !(DECISIONS as readonly string[]).includes(decision))
    throw usageError(`The decision must be one of ${DECISIONS.join(', ')}.`, USAGE)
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
  if (metricOnly) {
    const window: ReturnType<typeof pastWindow> & { period?: string } = values.baseline
      ? run.outside
        ? pastWindow(store, run)
        : {}
      : activeWindow(store, run, listRuns(store, { repo: root }))
    const metrics = await readMetrics(context, {
      ...window,
      ...(!values.baseline && run.rollout && !window.period
        ? { personPeriod: rolloutPersonPeriod(run) }
        : {}),
      when: values.baseline ? 'baseline' : 'current',
      cwd: values.baseline ? context.work : root,
      io,
      refresh: values.baseline,
      declaration,
      redefine,
    })
    if (values.json)
      printJson(io, 'wholeloop/learn@1', {
        host: hostFor(root, io.env, run.pr?.url).id,
        run: run.id,
        slug: run.slug,
        success: [],
        decision: null,
        note: null,
        ...(metrics.length ? metricOutput(metrics) : { metrics: [] }),
      })
    else io.out(metrics.length ? metricLines(metrics).join('\n') : 'No approved metrics to read.')
    return EXIT.ok
  }
  const runs = run.partOf ? listRuns(store, { repo: root }) : []
  const rolloutOwner = lastRolloutSlice(run, runs)
  if (rolloutOwner && (decision || against))
    throw new CliError(
      `The learn decision belongs to ${rolloutOwner.slug} after rollout.`,
      EXIT.refused,
      `run wl learn ${run.slug} to finish this slice.`,
    )
  const spec = readRunFile(store, run.id, planFile(run)) ?? ''
  if (against) {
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
    return showCase(
      run.slug,
      await askAgainst(context, against, evidence, io),
      Boolean(values.json),
      io,
    )
  }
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
  if (rolloutOwner) {
    if (run.phase !== 'learned')
      appendEvent(store, run.id, root, {
        type: 'learn.slice-completed',
        initiative: rolloutOwner.slug,
      })
    const follow = skillInvoker(io.env, root)('wl-rollout', rolloutOwner.slug)
    if (values.json)
      printJson(io, 'wholeloop/learn@1', {
        host: hostFor(root, io.env, run.pr?.url).id,
        run: run.id,
        slug: run.slug,
        success: [],
        decision: null,
        note: null,
        sliceCompleted: rolloutOwner.slug,
        follow,
      })
    else
      io.out(
        [
          `Completed ${run.slug}. The learn decision belongs to ${rolloutOwner.slug} after rollout.`,
          `Next: ${follow.command}${chainOn(root) ? ', in this turn.' : ''}`,
        ].join('\n'),
      )
    return EXIT.ok
  }
  const metrics = await readMetrics(context, { when: 'current', cwd: root, io })
  const commandResults: SuccessCommandResults = new Map()
  const options = { cwd: root, env: io.env, timeoutMs: TIMEOUT_MS, commandResults }
  const success = await checkSuccess(spec, {
    ...options,
    metrics,
    confirmations: run.confirmations,
  })
  const measurements = readPrdFields(parseSpec(spec).sections).metrics
  const impact = impactRows(metrics, measurements)
  const observation = learnObservation(impact, success)
  const anchor = [...history].reverse().find((event) => event.type === 'learn.checked')
  const lastRead = anchor?.observation
  const reading = { env: io.env, period: 'learn' }
  const prior = priorInputs(history, anchor, reply, metrics, run.confirmations)
  const adjusted = prior.adjusted
    ? learnObservation(
        impactRows(prior.metrics, measurements),
        await checkSuccess(spec, {
          ...options,
          metrics: prior.metrics,
          confirmations: prior.confirmations,
        }),
      )
    : undefined
  const changed = lastRead && observationChange(lastRead, adjusted ?? observation)
  // Keep the new question in the record even when the decision cannot be taken yet.
  if (!decision || (heard === 'yes' && changed)) {
    appendEvent(store, run.id, root, {
      type: 'learn.checked',
      observation,
      ...inputState(reply, lastRead, adjusted),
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
  const board = boardStandingOf(context)
  if (values.json) {
    printJson(io, 'wholeloop/learn@1', {
      host: hostFor(root, io.env, run.pr?.url).id,
      run: run.id,
      slug: run.slug,
      success,
      decision: decision ?? null,
      note: values.note ?? null,
      ...metricOutput(metrics),
      ...(heard ? { heard } : {}),
      ...(replaces ? { replaces } : {}),
      ...(decision && notCompared(impact).length ? { notCompared: notCompared(impact) } : {}),
      ...(followUp ? { followUp } : {}),
      ...(follow ? { follow } : {}),
      ...(run.confirmations ? { confirmations: run.confirmations } : {}),
      ...(pendingChecks.length ? { pendingChecks } : {}),
      ...(run.merge?.confirmed === undefined ? {} : { confirmed: run.merge.confirmed }),
      ...(board ? { board } : {}),
      ...(errors ? { errors: errors.report } : {}),
    })
    return EXIT.ok
  }
  const slice = sliceOf(run, runs)
  const initiative = runs.find((candidate) => candidate.id === run.partOf?.run)
  const owner = ownerOf(run, runs)
  const merged = initiative
    ? sliceRuns(initiative, runs).filter((item) => item.run?.merge).length
    : 0
  const lines = [
    ...(slice ? [sliceLine(slice), `${merged} of ${slice.of} slices merged.`] : []),
    ...(owner && initiativeComplete(owner, runs)
      ? [`${owner.scopeOf ? 'Scope' : 'Initiative'} ${owner.slug} is complete.`]
      : []),
    ...(run.merge?.confirmed?.length
      ? [
          'Confirmed by the reviewer before the merge:',
          ...run.merge.confirmed.map((text) => `- ${text}`),
        ]
      : []),
    ...(deployment?.state === 'failed' || deployment?.state === 'unknown'
      ? [deploymentLine(deployment)]
      : []),
    ...personCheckLines(run.confirmations),
    ...metricLines(metrics),
    ...boardLines(board),
    ...(!decision || errors?.unseen.length ? errorLines(errors?.report, run.slug) : []),
    ...(!decision && followUp
      ? [
          `Flag removal proposal: ${followUp.file} (${followUp.evidence}).`,
          ...(followUp.detail ? [followUp.detail] : []),
        ]
      : []),
    ...(success.length
      ? formatCriteria(success).map((line) => line.replace(/^Criteria:$/, 'Success:'))
      : [
          `The ${run.outside ? 'outcome' : 'spec'} says nothing about how to tell whether the change succeeded.`,
        ]),
    ...successCheckLines(pendingChecks),
    decision
      ? // The note is the person's own words, so it is quoted as given rather than spliced into a sentence.
        [
          `Recorded: ${decision}.${values.note ? ` Reason: ${values.note}` : ''}`,
          ...(replaces
            ? [`Replaces ${replaces.decision}${replaces.note ? `: ${replaces.note}` : '.'}`]
            : []),
          ...leftTaskLine(run, decision),
          ...notComparedLines(impact),
          ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
          ...(followUp
            ? [
                `Flag removal proposal: ${followUp.file} (${followUp.evidence}).`,
                ...(followUp.detail ? [followUp.detail] : []),
              ]
            : []),
          ...openScopesLine(store, root, run),
          // A slice's decision leads to the next slice of its initiative (#140).
          ...(follow
            ? [`Next: plan it now with ${follow.command}, in this turn, up to its approval.`]
            : run.partOf
              ? [followNext(chainOn(root))]
              : []),
        ].join('\n')
      : `Next: ${caseFirst(root, store, run, FINAL)}ask the person whether to keep the change, iterate on it or remove it, then run wl learn ${run.slug} --decision <keep|iterate|remove> --note "<why>"`,
  ]
  io.out(lines.join('\n'))
  return EXIT.ok
}
