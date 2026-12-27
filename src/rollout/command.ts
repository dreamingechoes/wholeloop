import { loadRun, requireOneRelease } from '../build/context.js'
import { resolveBindings } from '../integrations/bindings.js'
import { readOutcome } from '../outcome/document.js'
import { startOutcome, startUsage } from '../outcome/start.js'
import { rolloutObservation } from '../person/decision-state.js'
import { heardReply, requireReply } from '../person/heard.js'
import { initiativeComplete, missingSlices } from '../plan/initiative.js'
import { releasePlan } from '../release/launch.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import { applyChange, recordSent } from './answers.js'
import { proposeFlagBinding } from './binding-proposal.js'
import { percentOf } from './exposure.js'
import { observeRollout } from './observe.js'
import { response } from './response.js'
import { DECISIONS, type Decision, finish, prepare, type Rolling, show } from './rolling.js'
import { type RolloutState, startingRollout } from './state.js'

const USAGE =
  'wl rollout <slug> [--exposure <percent> | --decision widen|hold|rollback|adopt|restore --note "<why>" | --applied [--exposure <percent>] | --sent <audience> --note "<where and when>" | --decline-binding --note "<why>"] [--json]'

/** The run with its approved plan, once its change is out and the rollout is its own. */
function openRollout(slug: string | undefined, io: Io) {
  const loaded = loadRun(io, slug, USAGE, { allowOutside: true })
  const context = { ...loaded, run: readOutcome(loaded, io) }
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
  return { context, plan, rollout }
}

export const rolloutCommand: Command = {
  summary: 'Read flag exposure and prepare the next rollout step',
  forms: [
    {
      usage: USAGE,
      schemas: ['rollout@1'],
      does: 'Say who sees the change now, whether the next step is safe, and how to take it.',
      example: 'wl rollout clear-dates',
    },
    {
      usage: startUsage('rollout'),
      schemas: ['outcome-start@1'],
      does: 'Follow the rollout of a change that was built without wl.',
    },
  ],
  options: {
    exposure: 'The percentage that sees it now, when you read it because no command can.',
    decision:
      'What you decide. adopt takes a percentage that somebody set outside, and restore undoes it.',
    note: 'Why, or where and when a message was sent.',
    applied: 'You changed the flag as wl prepared it. wl reads it to be sure.',
    sent: 'The message for that audience is sent. It needs --note.',
    'decline-binding': 'Do not read the flag with the command that wl proposes. It needs --note.',
    change: 'The pull request, its address, or a commit of the default branch.',
    since: 'The day when a change without a commit was done, as in 2027-01-31.',
  },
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
    const decision = values.decision as Decision | undefined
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
    const { context, plan, rollout } = openRollout(slug, io)
    const { root, store, run } = context
    const { held, ...kept } = run.rollout ?? startingRollout(rollout.flag)
    // What the policy waited for ends with a decision of the person, or with their change in place.
    const state: RolloutState = held && !decision && !values.applied ? { ...kept, held } : kept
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
    const hearing = decision || values.sent || decline ? requireReply(history, root, io) : null
    const heard = hearing?.heard
    const reply = hearing?.reply ?? heardReply(history, root, io)
    const rolling: Rolling = {
      ...{ io, json: values.json, context, plan, rollout, history, bindings, binding, state },
      ...{ decision, note, declared, heard, reply, errors: null, readInputs: {} },
      period: `rollout:${state.steps.at(-1)?.id ?? 'start'}`,
      evidence: rolloutObservation(state),
    }

    if (decline && note) {
      rolling.state = { ...state, bindingDeclined: note }
      if (declared === null) return finish(rolling, rolling.state)
    }
    if (values.sent !== undefined) return recordSent(rolling, values.sent)
    if (values.applied) return applyChange(rolling)
    if (decision === 'widen' && state.pending)
      throw new CliError(
        'A change is already prepared.',
        EXIT.refused,
        `read it back with wl rollout ${run.slug} --applied.`,
      )
    if (state.pending) {
      if (decision === 'hold' && note)
        return finish(rolling, { ...state, decision: { decision, note } })
      if (decision === 'rollback' && note) return prepare(rolling, state, decision, note, 0, null)
      return show(rolling, state)
    }
    return observeRollout(rolling)
  },
}
