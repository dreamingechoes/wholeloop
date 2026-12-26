// wl learn <slug>: after release, check what the spec's Success section names and record what the
// person decided: keep the change, iterate on it, or remove it (#90). The decision is theirs; wl
// records it with the evidence it had.

import { askAgainst, recordCase, SAID_OPTIONS, saysCase, showCase } from '../against/ask.js'
import { learnEvidence } from '../against/evidence.js'
import { caseFirst, caseRead } from '../against/next.js'
import { BOARD_USAGE, boardCommand } from '../board/command.js'
import { boardLines, boardStandingOf } from '../board/standing.js'
import { loadRun, requireOneRelease } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { personCheckLines } from '../confirm/evidence.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput, readMetrics } from '../metrics/read.js'
import { readOutcome } from '../outcome/document.js'
import { startOutcome, startUsage } from '../outcome/start.js'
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
import { ERRORS_USAGE, errorsCommandRun, errorsForDecision } from '../product-errors/command.js'
import { errorObservation, readErrors } from '../product-errors/read.js'
import { errorLines } from '../product-errors/text.js'
import { awaitDeployment, deploymentLine } from '../release/deployment.js'
import { rolloutPersonPeriod } from '../rollout/state.js'
import {
  decisionFingerprint,
  learnObservation,
  observationChange,
} from '../shared/decision-state.js'
import { heardReply, requireReply, UNHEARD_LINE } from '../shared/heard.js'
import { inputState, priorInputs } from '../shared/reply-inputs.js'
import { followNext } from '../state/next.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { learnCheckpoint } from './checkpoint-command.js'
import { activeWindow, checkpointPlan, checkpointProgress, pastWindow } from './checkpoints.js'
import { planAfter, prepareFlagRemoval, rolloutReachedFull } from './follow-up.js'
import { type CheckpointDecision, impactRows, notCompared, notComparedLines } from './impact.js'
import { leftTaskLine, NEXT_USAGE, nextTaskCommand } from './next-task.js'
import { pendingSuccessChecks, requireSuccessChecks, successCheckLines } from './person-checks.js'
import { rehearseSuccess } from './rehearse.js'
import { openScopesLine } from './scope-standing.js'
import { checkSuccess, type SuccessCommandResults } from './success.js'

const USAGE =
  'wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]'
const REHEARSAL_USAGE = 'wl learn <slug> --rehearse [--json]'
const METRIC_USAGE =
  'wl learn <slug> [--baseline] [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]'
const AGAINST_USAGE = 'wl learn <slug> --against keep|iterate|remove [--json]'
const DECISIONS = ['continue', 'keep', 'iterate', 'remove'] as const
/** Continuing only waits for the next reading, so there is nothing to argue against. */
const FINAL = ['keep', 'iterate', 'remove'] as const
const TIMEOUT_MS = 10 * 60 * 1000

export const learnCommand: Command = {
  summary: 'Check whether a released change succeeded, and record the decision',
  usage: [
    USAGE,
    startUsage('learn'),
    AGAINST_USAGE,
    REHEARSAL_USAGE,
    METRIC_USAGE,
    BOARD_USAGE,
    ERRORS_USAGE,
    NEXT_USAGE,
  ],
  async run(args, io) {
    if (args[0] === 'start') return startOutcome('learn', args.slice(1), io)
    const { values, positionals } = parse(
      args,
      {
        decision: { type: 'string' },
        note: { type: 'string' },
        json: { type: 'boolean' },
        'no-wait': { type: 'boolean' },
        rehearse: { type: 'boolean' },
        baseline: { type: 'boolean' },
        metric: { type: 'string' },
        value: { type: 'string' },
        redefine: { type: 'string' },
        board: { type: 'boolean' },
        create: { type: 'boolean' },
        'next-task': { type: 'boolean' },
        at: { type: 'string' },
        errors: { type: 'boolean' },
        error: { type: 'string' },
        known: { type: 'boolean' },
        against: { type: 'string' },
        ...SAID_OPTIONS,
      },
      USAGE,
      true,
    )
    if (values.against !== undefined || saysCase(values)) {
      const { against, point, evidence, settles, json, ...others } = values
      if (
        positionals.length > 1 ||
        Object.keys(others).length ||
        (against !== undefined && saysCase(values))
      )
        throw usageError('Ask for a case before the decision, and not with it.', AGAINST_USAGE)
      if (against === undefined)
        return recordCase(positionals[0], { point, evidence, settles, json }, io)
    }
    const against = FINAL.find((option) => option === values.against)
    if (values.against !== undefined && !against)
      throw usageError(`Choose one of ${FINAL.join(', ')}.`, AGAINST_USAGE)
    if (values['next-task']) {
      const { 'next-task': _next, create, json, ...others } = values
      if (positionals.length > 1 || Object.keys(others).length)
        throw usageError('Send the next task separately from readings and decisions.', NEXT_USAGE)
      const found = loadRun(io, positionals[0], NEXT_USAGE, { allowOutside: true })
      return nextTaskCommand(found, { create, json }, io)
    }
    if (values.board || values.create || values.at !== undefined) {
      const { board, create, at, json, ...others } = values
      if (!board || positionals.length > 1 || Object.keys(others).length)
        throw usageError('Follow a board separately from readings and decisions.', BOARD_USAGE)
      return boardCommand(positionals[0], { create, at, json }, io)
    }
    if (values.errors || values.error !== undefined || values.known) {
      const { errors, error, known, note, json, ...others } = values
      if (
        positionals.length > 1 ||
        Object.keys(others).length ||
        (errors && (error || known || note))
      )
        throw usageError(
          'Look at the new errors, or mark one of them, and nothing else.',
          ERRORS_USAGE,
        )
      return errorsCommandRun(positionals[0], { errors, error, known, note, json }, io)
    }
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
      throw usageError(
        'Give the reason for changing a metric definition with --note.',
        METRIC_USAGE,
      )
    if ((declaration && redefine) || (metricOnly && (decision !== undefined || values.rehearse)))
      throw usageError(
        'Run a metric reading separately from rehearsal or a learn decision.',
        METRIC_USAGE,
      )
    if (values.rehearse) {
      if (decision !== undefined || values.note !== undefined || values['no-wait'])
        throw usageError('Rehearsal takes no learn decision, note or --no-wait.', REHEARSAL_USAGE)
      const { root, store, run } = loadRun(io, positionals[0], REHEARSAL_USAGE)
      return rehearseSuccess(io, root, store, run, Boolean(values.json))
    }
    if (decision !== undefined && !(DECISIONS as readonly string[]).includes(decision))
      throw usageError(`The decision must be one of ${DECISIONS.join(', ')}.`, USAGE)
    const loaded = loadRun(io, positionals[0], USAGE, { allowOutside: true })
    const context = { ...loaded, run: readOutcome(loaded, io.env) }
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
        env: io.env,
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
    const hearing = decision ? requireReply(history, root, io.env) : null
    const heard = hearing?.heard
    const reply = hearing?.reply ?? heardReply(history, root, io.env)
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
    const metrics = await readMetrics(context, { when: 'current', cwd: root, env: io.env })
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
  },
}
