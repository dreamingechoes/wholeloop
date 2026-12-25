// Rollout prepares what the person will do. Only an observed or declared read-back advances it.
import {
  BOARD_NOTES,
  type BoardStanding,
  boardLines,
  boardNotes,
  boardStandingOf,
} from '../board/standing.js'
import { loadRun, requireOneRelease } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import {
  preparationLines,
  repositoryHandoffs,
  type SkillHandoff,
} from '../integrations/repository-skill.js'
import { readMetrics } from '../metrics/read.js'
import { readOutcome } from '../outcome/document.js'
import { startOutcome, startUsage } from '../outcome/start.js'
import { initiativeComplete, missingSlices, ownerOf } from '../plan/initiative.js'
import { baselineProblem, readPrdFields } from '../plan/prd-fields.js'
import { errorsForDecision } from '../product-errors/command.js'
import { type ErrorView, errorObservation, readErrors } from '../product-errors/read.js'
import { ERRORS_NEXT, errorLines } from '../product-errors/text.js'
import { draftFor, releasePlan } from '../release/launch.js'
import { writeReleaseSection } from '../release/sections.js'
import {
  decisionFingerprint,
  observationChange,
  rolloutObservation,
} from '../shared/decision-state.js'
import { heardReply, requireReply } from '../shared/heard.js'
import { inputState, priorInputs } from '../shared/reply-inputs.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, newRunId, readRun } from '../state/store.js'
import { proposeFlagBinding } from './binding-proposal.js'
import { criteriaFor, preventsWidening } from './criteria.js'
import { flagChange, percentOf, readExposure } from './exposure.js'
import { ROLLOUT_NOTES, rolloutNotes } from './notes.js'
import {
  type PendingRollout,
  type RolloutState,
  rolloutDue,
  rolloutLine,
  rolloutPersonPeriod,
  startingRollout,
  stepNumbers,
} from './state.js'

const USAGE =
  'wl rollout <slug> [--exposure <percent> | --decision widen|hold|rollback|adopt|restore --note "<why>" | --applied [--exposure <percent>] | --sent <audience> --note "<where and when>" | --decline-binding --note "<why>"] [--json]'
const DECISIONS = ['widen', 'hold', 'rollback', 'adopt', 'restore'] as const

function criterionCommand(slug: string, criterion: RolloutState['criteria'][number]) {
  const { kind, confirm, reading } = criterion
  if (confirm)
    return `wl confirm ${slug} '${confirm.replaceAll("'", "'\\''")}'${kind === 'rollback' ? ' --not' : ''} --note "<what the person saw>"`
  if (reading) return `wl learn ${slug} --metric ${reading} --value "<reading>"`
  return null
}

function response(
  io: Io,
  slug: string,
  run: string,
  state: RolloutState,
  json?: boolean,
  proposal?: NonNullable<ReturnType<typeof proposeFlagBinding>>,
  handoffs: SkillHandoff[] = [],
  preparedLines: string[] = [],
  board: BoardStanding | null = null,
  errors: ErrorView | null = null,
) {
  if (json)
    printJson(io, 'wholeloop/rollout@1', {
      run,
      slug,
      rollout: state,
      ...(proposal ? { bindingProposal: proposal } : {}),
      ...(handoffs.length ? { handoffs } : {}),
      ...(board ? { board } : {}),
      ...(errors ? { errors: errors.report } : {}),
    })
  else if (proposal)
    io.out(
      [
        `The merged slice ${proposal.slice} has a Success command reading ${state.flag}.`,
        proposal.command,
        `Next: offer the binding, or record the person's decline with wl rollout ${slug} --decline-binding --note "<why>".`,
      ].join('\n'),
    )
  else
    io.out(
      [
        ...(state.drift
          ? [
              `Exposure moved outside a recorded step: read ${state.drift.observed}%, last recorded ${state.drift.recorded}%.`,
              `Next: ask the person whether to record it with wl rollout ${slug} --decision adopt --note "<why>" or prepare the previous exposure with wl rollout ${slug} --decision restore --note "<why>".`,
            ]
          : []),
        `Rollout: ${rolloutLine({ rollout: state })} (${state.exposure.evidence}).`,
        ...(state.exposure.detail ? [state.exposure.detail] : []),
        ...boardLines(board),
        ...preparedLines,
        ...(state.baselineProblems ?? []),
        ...state.criteria.map(
          ({ kind, text, met, evidence, value }) =>
            `- ${kind}: ${text} · ${met === null ? 'unverified' : met ? 'met' : 'not met'}${value ? ` (${value})` : ''} (${evidence})`,
        ),
        ...state.criteria.flatMap((criterion) => {
          const command = criterionCommand(slug, criterion)
          return command
            ? [`Run ${command}.`]
            : criterion.note
              ? [`Checked by the person: ${criterion.note}`]
              : []
        }),
        ...errorLines(errors?.report, slug),
        ...(state.decision
          ? [
              `Decision: ${state.decision.correction ?? state.decision.decision} · ${state.decision.note}`,
            ]
          : []),
        ...(state.pending
          ? [
              `Prepared change: ${state.pending.change}`,
              ...state.pending.messages.flatMap(({ audience, text, skill }) => [
                `Draft for ${audience}${skill ? ` (prepare with ${skill})` : ''}:`,
                text,
              ]),
              `Next: run wl rollout ${slug} --applied after the person applies the change.`,
            ]
          : state.due === 'observe' && state.exposure.channel === 'person'
            ? [
                `Next: ask the person for the exposure, then run wl rollout ${slug} --exposure <percent>.`,
              ]
            : errors?.report.errors.length
              ? [ERRORS_NEXT]
              : []),
        ...state.sent.map(
          ({ audience, note, evidence }) => `Sent to ${audience}: ${note} (${evidence}).`,
        ),
      ].join('\n'),
    )
  return EXIT.ok
}

type Scope = ReturnType<typeof loadRun>

function messagesFor(
  scope: Scope,
  plan: ReturnType<typeof releasePlan>,
  bindings: Binding[],
  percent: number,
) {
  const { root, store, run } = scope
  const runs = run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
  const notes =
    run.launch?.notes ??
    runs.find((slice) => slice.launch?.notes && ownerOf(slice, runs)?.id === run.id)?.launch?.notes
  return plan.launch.flatMap(({ audience, channel, message }) => {
    const target = bindings.find(({ point }) => point === `comms.${audience}`)
    if (target?.channel === 'none') return []
    const hasPercent = (text: string) => text.includes('{percent}')
    const draft =
      draftFor(notes, audience) ?? message ?? plan.spec.sections.get('Goal') ?? plan.spec.title
    const text = `${draft.replaceAll('{flag}', plan.rollout?.flag ?? '').replaceAll('{percent}', String(percent))}${
      hasPercent(draft) ? '' : `\n\n${plan.rollout?.flag ?? 'Flag'} exposure: ${percent}%.`
    }${target?.channel === 'person' && target.source !== channel ? `\n\nChannel: ${target.source}.` : ''}`
    return {
      audience,
      text,
      evidence: 'prepared' as const,
      ...(target?.channel === 'repository-skill' ? { skill: target.source } : {}),
    }
  })
}

export const rolloutCommand: Command = {
  summary: 'Read flag exposure and prepare the next rollout step',
  usage: [USAGE, startUsage('rollout')],
  async run(args, io) {
    if (args[0] === 'start') return startOutcome('rollout', args.slice(1), io)
    const {
      values,
      positionals: [slug, ...extra],
    } = parse(
      args,
      {
        decision: { type: 'string' },
        note: { type: 'string' },
        applied: { type: 'boolean' },
        exposure: { type: 'string' },
        sent: { type: 'string' },
        'decline-binding': { type: 'boolean' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const note = values.note?.trim()
    const decision = values.decision as (typeof DECISIONS)[number] | undefined
    const decline = values['decline-binding'] === true
    const declared = percentOf(values.exposure)
    if (
      extra.length ||
      (decision !== undefined && !DECISIONS.includes(decision)) ||
      (values.exposure !== undefined && declared === null) ||
      [decision !== undefined, values.applied === true, values.sent !== undefined, decline].filter(
        Boolean,
      ).length > 1 ||
      Boolean(decision || values.sent || decline) !== Boolean(note) ||
      (((decision && decision !== 'adopt' && decision !== 'restore') || values.sent) &&
        declared !== null)
    )
      throw usageError(
        'Choose one rollout action, give its note when needed, and use exposure between 0 and 100.',
        USAGE,
      )
    const loaded = loadRun(io, slug, USAGE, { allowOutside: true })
    const context = { ...loaded, run: readOutcome(loaded, io.env) }
    const { root, store, run } = context
    requireOneRelease(run, 'wl rollout')
    const plan = releasePlan(context)
    const rollout = plan.rollout
    if (!rollout)
      throw new CliError(
        run.outside
          ? `The outcome of ${run.slug} has no rollout.`
          : 'The approved plan has no rollout.',
        EXIT.refused,
        run.outside
          ? `wl rollout start ${run.slug} adds its flag and its steps.`
          : 'read the rollout section of the approved plan.',
      )
    if (plan.inherited && run.partOf)
      throw new CliError(
        `The rollout belongs to ${plan.owner}.`,
        EXIT.refused,
        `run wl rollout ${plan.owner}.`,
      )
    const runs = run.kind === 'initiative' ? listRuns(store, { repo: root }) : []
    if (!run.merge && !run.outside && !initiativeComplete(run, runs))
      throw new CliError(
        run.scopeOf
          ? `The rollout starts after every slice of ${run.slug} merges. ${missingSlices(run, runs)}`
          : 'The rollout starts after the change merges.',
        EXIT.refused,
        run.kind === 'initiative'
          ? 'record the merges of the initiative slices.'
          : `run wl release ${run.slug} after merging.`,
      )
    let state = run.rollout ?? startingRollout(rollout.flag)
    const history = readRun(store, run.id)
    const bindings = resolveBindings(root, store)
    const binding = bindings.find(({ point }) => point === rollout.flag)
    if (!values.applied && !decision && declared !== null && binding?.channel === 'command')
      throw new CliError(
        'A command reads this flag.',
        EXIT.refused,
        `record the person's decision with wl rollout ${run.slug} --decision widen --note "<why>", then read the flag back with wl rollout ${run.slug} --applied after they apply the change.`,
      )
    const proposal =
      !binding && !state.bindingDeclined ? proposeFlagBinding(context, rollout.flag) : null
    if (proposal && !decline && !values.applied && values.sent === undefined) {
      if (decision || declared !== null)
        throw new CliError(
          'A merged slice already reads this flag.',
          EXIT.refused,
          `run wl rollout ${run.slug} to review the binding with the person.`,
        )
      return response(io, run.slug, run.id, state, values.json, proposal)
    }
    if (decline && !proposal)
      throw new CliError(
        'There is no flag binding to decline.',
        EXIT.refused,
        `run wl rollout ${run.slug}.`,
      )
    const hearing = decision || values.sent || decline ? requireReply(history, root, io.env) : null
    const heard = hearing?.heard
    const reply = hearing?.reply ?? heardReply(history, root, io.env)
    let evidence = rolloutObservation(state)
    let readInputs: ReturnType<typeof inputState> = {}
    let errors: ErrorView | null = null

    const record = (next: RolloutState, decided = false) => {
      const current = readRun(store, run.id).filter(({ type }) => type === 'rollout.updated').length
      if (current !== history.filter(({ type }) => type === 'rollout.updated').length)
        throw new CliError(
          'The recorded rollout changed while reading it.',
          EXIT.refused,
          `run wl rollout ${run.slug} again.`,
        )
      appendEvent(store, run.id, root, {
        type: 'rollout.updated',
        rollout: next,
        ...(decided && heard
          ? {
              heard,
              decisionState: decisionFingerprint([...evidence, ...errorObservation(errors)]),
              ...(reply ? { replyAt: reply.at } : {}),
            }
          : readInputs),
      })
      writeReleaseSection(
        store,
        run.id,
        plan.spec.title || run.slug,
        ROLLOUT_NOTES,
        rolloutNotes(next),
      )
      writeReleaseSection(store, run.id, run.slug, BOARD_NOTES, boardNotes(run.board))
    }
    const show = (next: RolloutState) => {
      const action = next.pending ?? next.steps.at(-1)
      const handoffs = action
        ? repositoryHandoffs(
            context,
            action.messages.map(({ audience }) => `comms.${audience}`),
            io.env,
            action.id,
          )
        : []
      return response(
        io,
        run.slug,
        run.id,
        next,
        values.json,
        undefined,
        handoffs,
        values.json ? [] : handoffs.flatMap((handoff) => preparationLines(context, handoff)),
        // A step that was applied a moment ago already puts the board behind.
        boardStandingOf({ ...context, run: { ...run, rollout: next } }),
        // After a decision the person knows them, and the next action is the one to read.
        decision && !errors?.unseen.length ? null : errors,
      )
    }
    const finish = (next: RolloutState) => {
      record(next, Boolean(heard))
      return show(next)
    }
    const verifyReading = (
      seen: RolloutState,
      adjusted?: ReturnType<typeof rolloutObservation>,
    ) => {
      const observed = rolloutObservation(seen)
      const changed = run.rollout && observationChange(evidence, adjusted ?? observed)
      if (heard === 'yes' && changed) {
        record(seen)
        throw new CliError(
          `The state changed: ${changed}.`,
          EXIT.refused,
          `show the updated rollout to the person and ask for their decision before running wl rollout ${run.slug} again.`,
        )
      }
      evidence = observed
    }

    const period = `rollout:${state.steps.at(-1)?.id ?? 'start'}`
    // Going back to 0% never waits for a tracker, and holding or widening can depend on what it saw.
    const seeErrors = async () => {
      errors = await errorsForDecision(
        context,
        { env: io.env, period },
        { heard, reply, show: `wl rollout ${run.slug}` },
      )
    }

    if (decline && note) {
      state = { ...state, bindingDeclined: note }
      if (declared === null) return finish(state)
    }

    if (values.sent !== undefined) {
      const action = state.pending ?? state.steps.at(-1)
      const activity = action?.id ?? 'release'
      const audience = values.sent
      const known =
        action?.messages.some((message) => message.audience === audience) ??
        plan.launch.some((item) => item.audience === audience)
      if (!known || !note)
        throw new CliError(
          `No prepared message for ${audience}.`,
          EXIT.refused,
          'choose an audience from the release or rollout drafts.',
        )
      const sent = { activity, audience, note, evidence: 'declared by the person' as const }
      return finish({
        ...state,
        sent: [
          ...state.sent.filter((item) => item.activity !== activity || item.audience !== audience),
          sent,
        ],
      })
    }

    if (values.applied) {
      const pending = state.pending
      if (!pending)
        throw new CliError(
          'No rollout change is prepared.',
          EXIT.refused,
          `run wl rollout ${run.slug} first.`,
        )
      const exposure = await readExposure(
        context,
        binding,
        history,
        io.env,
        pending.id,
        declared ?? undefined,
      )
      if (exposure.percent !== pending.percent)
        throw new CliError(
          `The prepared step needs ${pending.percent}%, and the read-back was ${exposure.percent === null ? 'unavailable' : `${exposure.percent}%`}.`,
          EXIT.refused,
          exposure.channel === 'person'
            ? `ask the person to confirm the flag setting, then run wl rollout ${run.slug} --applied --exposure <percent>.`
            : `confirm the flag setting and run wl rollout ${run.slug} --applied again.`,
        )
      const steps = [
        ...state.steps,
        {
          id: pending.id,
          step: pending.step,
          decision: pending.decision,
          ...(pending.correction ? { correction: pending.correction } : {}),
          at: new Date().toISOString(),
          note: pending.note,
          exposure,
          messages: pending.messages,
        },
      ]
      const step = pending.step
      const next = { ...state, exposure, pending: null, step, steps, criteria: [] }
      return finish({ ...next, due: rolloutDue(next, stepNumbers(rollout, exposure.percent).next) })
    }

    if (decision === 'widen' && state.pending)
      throw new CliError(
        'A change is already prepared.',
        EXIT.refused,
        `read it back with wl rollout ${run.slug} --applied.`,
      )

    const prepare = (
      current: RolloutState,
      action: PendingRollout['decision'],
      why: string,
      percent: number,
      step: number | null,
      correction?: 'restore',
    ) => {
      const pending: PendingRollout = {
        id: newRunId('rollout'),
        step,
        decision: action,
        note: why,
        percent,
        change: flagChange(rollout.flag, percent, binding),
        messages: correction ? [] : messagesFor(context, plan, bindings, percent),
        ...(correction ? { correction } : {}),
        evidence: 'prepared',
      }
      return finish({
        ...current,
        due: 'apply',
        pending,
        decision: { decision: action, note: why, ...(correction ? { correction } : {}) },
      })
    }
    if (state.pending) {
      if (decision === 'hold' && note) return finish({ ...state, decision: { decision, note } })
      if (decision === 'rollback' && note) return prepare(state, decision, note, 0, null)
      return show(state)
    }

    const purpose = `${decision === 'widen' ? 'widen' : 'observe'}:${state.steps.at(-1)?.id ?? 'start'}`
    const reading = await readExposure(
      context,
      binding,
      history,
      io.env,
      purpose,
      declared ?? undefined,
    )
    const exposure =
      reading.channel === 'person' &&
      reading.percent === null &&
      state.exposure.channel === 'person' &&
      state.exposure.percent !== null
        ? state.exposure
        : reading
    const recorded = state.steps.at(-1)?.exposure.percent ?? 0
    const { drift: _priorDrift, ...known } = state
    if (exposure.percent !== null && exposure.percent !== recorded) {
      const { step, next } = stepNumbers(rollout, exposure.percent)
      const seen = { ...known, exposure, criteria: [] }
      if (decision === 'restore' || decision === 'adopt')
        verifyReading({ ...seen, due: 'observe', drift: { recorded, observed: exposure.percent } })
      if (decision === 'restore' && note)
        return prepare(
          seen,
          recorded > exposure.percent ? 'widen' : 'rollback',
          note,
          recorded,
          state.step,
          'restore',
        )
      if (decision === 'adopt' && note && (step !== null || exposure.percent === 0)) {
        const change = {
          correction: 'adopt' as const,
          decision: exposure.percent > recorded ? ('widen' as const) : ('rollback' as const),
          note,
        }
        const applied = {
          ...change,
          id: newRunId('rollout'),
          step,
          at: new Date().toISOString(),
          exposure,
          messages: [],
        }
        const adopted = {
          ...seen,
          step,
          steps: [...state.steps, applied],
          decision: change,
        }
        return finish({ ...adopted, due: rolloutDue(adopted, next) })
      }
      const drifted = {
        ...seen,
        due: 'observe' as const,
        drift: { recorded, observed: exposure.percent },
      }
      if (decision) {
        record(drifted)
        throw new CliError(
          `Exposure moved outside a recorded step: read ${exposure.percent}%, last recorded ${recorded}%.`,
          EXIT.refused,
          `run wl rollout ${run.slug} to review the options with the person.`,
        )
      }
      return finish(drifted)
    }
    if (decision === 'adopt' || decision === 'restore')
      throw new CliError(
        'There is no observed exposure drift to resolve.',
        EXIT.refused,
        `run wl rollout ${run.slug}.`,
      )
    if (decision === 'hold' || decision === 'rollback') verifyReading({ ...known, exposure })
    if (decision === 'hold' && note) {
      await seeErrors()
      return finish({ ...known, exposure, decision: { decision, note } })
    }
    if (decision === 'rollback' && note) return prepare(known, decision, note, 0, null)
    const { step, next } = stepNumbers(rollout, exposure.percent)
    const measurements = readPrdFields(plan.spec.sections).metrics
    const metrics =
      exposure.percent === null
        ? []
        : await readMetrics(context, {
            when: 'current',
            period: `rollout:${purpose}`,
            personPeriod: rolloutPersonPeriod(run),
            cwd: root,
            env: io.env,
          })
    const criteria = criteriaFor(
      rollout,
      step,
      next,
      metrics,
      measurements,
      run.confirmations,
      state.steps,
    )
    const baselineProblems = measurements.flatMap((measurement) => {
      const problem = baselineProblem(measurement)
      return problem &&
        metrics.find(({ metric }) => metric === measurement.metric)?.baseline?.value == null
        ? [problem]
        : []
    })
    const seen = {
      ...known,
      step,
      exposure,
      criteria,
      baselineProblems: baselineProblems.length ? baselineProblems : undefined,
    }
    const anchor = [...history].reverse().find((event) => event.type === 'rollout.updated')
    const prior = priorInputs(
      history,
      anchor,
      reply,
      metrics,
      run.confirmations,
      rolloutPersonPeriod(run),
    )
    const adjusted = prior.adjusted
      ? rolloutObservation({
          ...seen,
          due: rolloutDue(seen, next),
          criteria: criteriaFor(
            rollout,
            step,
            next,
            prior.metrics,
            measurements,
            prior.confirmations,
            state.steps,
          ),
        })
      : undefined
    readInputs = inputState(reply, evidence, adjusted)
    if (decision === 'widen' && note) {
      verifyReading({ ...seen, due: rolloutDue(seen, next) }, adjusted)
      await seeErrors()
      const target = next === null ? undefined : rollout.steps[next - 1]
      const failed = preventsWidening(criteria)
      if (!target || exposure.percent === null || failed.length) {
        record({ ...seen, due: rolloutDue(seen, next) })
        const reason = !target
          ? 'Exposure does not have a next approved step.'
          : failed
              .map(
                (criterion) =>
                  `${criterion.kind}: ${criterion.text}. Run ${criterionCommand(run.slug, criterion) ?? `wl rollout ${run.slug}`}.`,
              )
              .join(' ')
        throw new CliError(
          `Cannot widen. ${reason}${baselineProblems.length ? ` ${baselineProblems.join(' ')}` : ''}`,
          EXIT.refused,
          `review the recorded exposure and criteria with wl rollout ${run.slug}.`,
        )
      }
      const steps = seen.steps.map((item, index) =>
        index === seen.steps.length - 1 && item.step === step ? { ...item, exitMet: true } : item,
      )
      return prepare({ ...seen, steps }, decision, note, target.exposure, next)
    }
    if (!decision) errors = await readErrors(context, { env: io.env, period })
    return finish({ ...seen, due: rolloutDue(seen, next) })
  },
}
