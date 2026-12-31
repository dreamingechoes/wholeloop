// wl run <slug>: goes on with a run under its policy, from the terminal of a person or of a client.
import { loadRun, type RunContext, requireOwnPlan } from '../build/context.js'
import { changeFlow } from '../contracts/shared.js'
import { modelLine } from '../cost/models.js'
import { moveCards } from '../factory/move.js'
import { inOwnTerminal } from '../person/place.js'
import { approvalLines } from '../plan/approval.js'
import { sliceRuns, waitingFor } from '../plan/initiative.js'
import { isWorkType } from '../plan/naming.js'
import { reviewedLines } from '../plan/review-lines.js'
import { startPlan } from '../plan/start.js'
import { decisionLine } from '../policy/decision.js'
import { activePolicy, applyBudget, ask, type Policy } from '../policy/policy.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { findRun, listRuns } from '../state/runs.js'
import { newRunId } from '../state/store.js'
import { keepProofs } from '../view/proof/keep.js'
import { currentChoices, neededChoices, requireClients, reviewsOn } from './clients.js'
import { asked, drive, waits } from './drive.js'
import { type HeadlessReport, USAGE } from './driving.js'
import { escalationOn, movedLine } from './escalation.js'
import { ownTerminal } from './guard.js'
import { historyLines } from './history.js'
import { reviewLines } from './review.js'
import { modelSteps } from './stage.js'
import { turnLine } from './turn-line.js'

const IDEA =
  'wl run --idea "<text>" --type <kind> [--flow light|full] [--client <id>] [--model <id>] [--guide <name>] [--json]'

/**
 * What a run did and why it ended. The stop goes last with its next step, because it is what the
 * person needs.
 */
export function reportLines(report: HeadlessReport) {
  return [
    `${report.slug}: ${report.endpoint}.`,
    ...(report.history?.some(({ round }) => round > 1)
      ? [
          'Recorded work',
          ...historyLines(report.history),
          ...report.turns
            .filter(
              (turn) =>
                turn.refused || turn.looks || turn.reads || turn.interrupted || turn.insteadOf,
            )
            .map((turn) => `- ${turnLine(turn)}`),
        ]
      : report.turns.map((turn) => `- ${turnLine(turn)}`)),
    ...(report.movedUp ? [movedLine(report.movedUp)] : []),
    ...(report.models && report.models.length > 1 ? [modelLine(report.models)] : []),
    ...(report.planReviews
      ? ['Review of the spec, a score for each round:', ...reviewedLines(report.planReviews)]
      : []),
    ...(report.review ? reviewLines(report.review) : []),
    ...report.decisions.map((decision) => `- ${decisionLine(decision)}`),
    ...(report.pullRequest ? [report.pullRequest] : []),
    ...(report.stop ? [report.stop.message] : []),
    ...(report.approve ? approvalLines(report.approve) : []),
    ...(report.stop ? [`Next: ${report.stop.next}`] : []),
    ...(report.warning ? [report.warning] : []),
  ]
}

function ideaSlug(text: string) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const stem = words.slice(0, 4).join('-').slice(0, 33).replace(/-+$/, '') || 'new'
  return newRunId(stem)
}

function requireSameFlow(run: RunState | null, requested: RunState['flow']) {
  if (!run || !requested || requested === run.flow) return
  const reason = run.flow ? `started with flow ${run.flow}` : 'started before the flow was recorded'
  throw new CliError(
    `${run.slug} ${reason} and cannot change it now.`,
    EXIT.refused,
    `resume with wl run ${run.slug} without --flow.`,
  )
}

async function initiativeSlug(
  io: Io,
  context: RunContext,
  starting: () => void,
  { until, integration }: Pick<Policy, 'until' | 'integration'>,
  replying: boolean,
  flow?: RunState['flow'],
) {
  const integrationBase = integration ?? undefined
  const { root, store, run } = context
  requireOwnPlan(run)
  if (!run.slices || !run.specHash) return ask('The initiative needs the person’s approved PRD.')
  const slices = sliceRuns(run, listRuns(store, { repo: root }))
  const done = (slice: RunState) =>
    Boolean(slice.merge || (integrationBase && slice.integrated?.branch === integrationBase))
  const open = slices.filter(
    ({ run: current }, index) =>
      !(current && (done(current) || current.scopeOf)) &&
      !waitingFor(run, slices, index, done).length,
  )
  // One scope must not hold the others while its slice waits for the person.
  const asking = run.scopes ? open.filter(({ run: current }) => asked(store, current)) : []
  if (replying && asking.length > 1)
    throw new CliError(
      `${asking.map(({ slice }) => slice.slug).join(' and ')} wait for an answer, and it can only be for one.`,
      EXIT.refused,
      `answer each with wl run <slug> --reply "<answer>".`,
    )
  const [ready = open[0]] = !run.scopes
    ? open
    : replying
      ? asking
      : open.filter(({ run: current }) => !waits(store, current, until))
  if (!ready) return ask('The initiative has no next slice with all prerequisites recorded.')
  requireSameFlow(ready.run, flow)
  if (!ready.run) {
    starting()
    await startPlan(['--in', run.slug, '--', ready.slice.slug, ready.slice.delivers], io, {
      integrationBase,
      flow,
    })
  }
  return ready.slice.slug
}

export const runCommand: Command = {
  summary: 'Advance a run under the repository’s policy',
  forms: [
    {
      usage: USAGE,
      schemas: ['run@1'],
      does: 'Take one piece of work as far as the policy allows, with nobody at the keyboard.',
      example: 'wl run clear-dates',
    },
    {
      name: '--idea',
      usage: IDEA,
      schemas: ['run@1'],
      does: 'Start from an idea that nobody planned yet.',
    },
  ],
  options: {
    flow: 'Choose light or full for this change only, before its plan starts.',
    reply:
      'Your answer to the question that stopped it. It is a decision, so only you can give it.',
    client: 'The client for this time. Without it, the one of your settings.',
    model: 'The model for this time. Without it, the one of your settings.',
    guide: 'The guide that the model reads for this step. Without it, the one of its settings.',
    idea: 'What should change.',
    type: 'The kind of change, such as fix or feat. The policy has to allow it.',
  },
  async run(args, io) {
    const {
      values,
      positionals: [named, ...extra],
    } = parse(
      args,
      {
        idea: { type: 'string' },
        type: { type: 'string' },
        flow: { type: 'string' },
        reply: { type: 'string' },
        client: { type: 'string' },
        model: { type: 'string' },
        guide: { type: 'string' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const flow = changeFlow.enum.find((value) => value === values.flow)
    if (values.flow !== undefined && !flow) throw usageError('flow must be light or full.', USAGE)
    const idea = values.idea?.trim()
    if (
      extra.length ||
      Boolean(named) === Boolean(idea) ||
      (idea && values.reply !== undefined) ||
      (!idea && values.type) ||
      (values.reply !== undefined && !values.reply.trim())
    )
      throw usageError('Name one slug or describe one new idea with its type.', USAGE)
    if (values.reply !== undefined) ownTerminal(io)
    if (flow) ownTerminal(io)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const current = named ? findRun(store, root, named) : null
    if (current?.kind !== 'initiative') requireSameFlow(current, flow)
    const grant = activePolicy(store, root)
    const quiet: Io = { ...io, unattended: true, out() {}, err() {} }
    // Before anything is recorded, so a refusal leaves no run behind.
    const starting = () =>
      requireClients(
        neededChoices(
          modelSteps(null, grant.until, reviewsOn(root, store)),
          currentChoices(root, store, io.env, values),
          { escalate: escalationOn(root, store) },
        ),
        io.env,
        USAGE,
        root,
      )
    let slug = named ?? ideaSlug(idea ?? '')
    if (idea) {
      if (!values.type || !isWorkType(values.type))
        throw usageError('A new idea needs its work type.', IDEA)
      if (!grant.kinds.includes(values.type))
        return ask(`The policy does not cover ${values.type} work.`)
      applyBudget(grant, store, io.env)
      starting()
      await startPlan(['--type', values.type, '--', slug, idea], quiet, { flow })
    } else if (current?.kind === 'initiative') {
      applyBudget(grant, store, io.env)
      slug = await initiativeSlug(
        quiet,
        loadRun(io, slug, USAGE),
        starting,
        grant,
        values.reply !== undefined,
        flow,
      )
    }
    const notes: string[] = []
    const report = await drive(
      slug,
      { ...io, progress: (line) => io.err(line) },
      {
        ...values,
        person: Boolean(named && inOwnTerminal(io)),
        waits: true,
      },
    ).finally(() => moveCards({ root, store, io, notes, byHand: true }, slug))
    keepProofs({ root, store, env: io.env, now: io.clock?.now() ?? Date.now() }, notes)
    for (const note of notes) io.err(note)
    if (values.json) printJson(io, 'wholeloop/run@1', report)
    else io.out(reportLines(report).join('\n'))
    return report.stop?.reason === 'endpoint' ? EXIT.ok : EXIT.refused
  },
}
