// The review of an unattended build from several angles (#521). The angles run inside one step of the
// controller, and each turn is recorded like any other, so the policy counts it as it ends.
import { ADAPTERS } from '../../adapters/index.js'
import type { RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import type { headlessStop, headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { levelOf, reviewPlanRound } from '../plan/review.js'
import { checkedText } from '../plan/standing.js'
import { decidesAlone } from '../policy/decision.js'
import { ask, type Policy, usageFor } from '../policy/policy.js'
import { inspectBuild } from '../review/acceptance.js'
import { choiceLines, waitingLine } from '../review/angle-lines.js'
import { type ReviewGate, startersOf } from '../review/gate.js'
import { heldGate } from '../review/held.js'
import { editedAngles, openAngles, withPaths } from '../review/open-angles.js'
import { pinTree } from '../review/pinned.js'
import { qaReaders } from '../review/qa-report.js'
import { needsQa, openRound, recordRound, reviewBase } from '../review/round.js'
import { type AngleTurn, runAngles } from '../review/run-angles.js'
import { answered, countedFindings, resultOf, silentOf } from '../review/score.js'
import { patience } from '../shared/clock.js'
import { CliError } from '../shared/errors.js'
import { headCommit, treeOf } from '../shared/git.js'
import type { ReviewSession } from '../state/reviews.js'
import { checkedTree } from '../state/run-state.js'
import { appendEvent, readRun, readRunFile, takeRepositoryTask } from '../state/store.js'
import { type Choice, choiceName, type Given } from './choice.js'
import {
  type AnglePlan,
  angleNeeds,
  anglePlan,
  requireAngles,
  requireClients,
  specAngles,
} from './clients.js'
import { limitProblem, resumeText } from './limit.js'
import { announceStart, type PhaseIo } from './phase-lines.js'
import { alteredBrief, committedChange, personLines, reviewStop } from './review.js'

type Stop = Value<typeof headlessStop>
const LIMIT_MS = 10 * 60 * 1000

/** How the record of the run tells a turn of an angle. */
export function turnOfAngle(
  review: string,
  angle: string,
  turn: AngleTurn,
  /** What it counts for when its client keeps records and left none for this turn. */
  reserved: number,
  step: 'plan' | 'build' = 'build',
): Value<typeof headlessTurn> {
  const { refutes, client, model, at, seconds, tokens, session, problem, environment } = turn
  const unmeasured = tokens === null && Boolean(ADAPTERS[client]?.readSession)
  return {
    step,
    review,
    angle,
    ...(turn.insteadOf ? { insteadOf: turn.insteadOf } : {}),
    ...(refutes ? { refutes } : {}),
    at,
    seconds,
    tokens: unmeasured ? reserved : tokens,
    ...(unmeasured ? { allowance: true as const } : {}),
    recorded: [],
    ...(problem ? { message: problem } : {}),
    ...(session ? { session } : {}),
    client,
    model,
    ...(environment ? { environment } : {}),
  }
}

/** The questions of the review of a run. What the run was started with stays its first choice. */
export const runPlan = (
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
  given: Given,
  review?: Choice,
  /** Known once there is a build. Until then the clients are looked for with what is there now. */
  change?: { base: string; paths?: readonly string[] },
  /** The build started with these angles, and nothing takes one away from it. */
  gate?: ReviewGate,
): AnglePlan =>
  anglePlan(root, store, env, {
    ...(gate ? { names: gate.angles.map(({ angle }) => angle) } : {}),
    given: {
      ...(given.client ? { client: given.client } : {}),
      ...(given.model ? { model: given.model } : {}),
    },
    ...(review ? { review } : {}),
    ...(change ? { change } : {}),
  })

/** The files that passed the checks, which nobody committed yet. */
function checkedChange({ root, store, run, work }: RunContext) {
  const { lastCheck } = run
  const [tree, base] = [workingTree(work), reviewBase(run)]
  if (!base || !lastCheck?.passed || !checkedTree(lastCheck, tree))
    return ask('The checkout does not hold the files that passed the checks.')
  return {
    ...{ target: `run:${run.slug}`, url: null, base, head: pinTree(root, tree, headCommit(work)) },
    intent: `Approved spec for ${run.slug} as intent.`,
    text: [
      readRunFile(store, run.id, 'spec.md') ?? '',
      ...personLines(readRun(store, run.id)),
      ...alteredBrief(run),
    ].join('\n'),
  }
}

/** Reserve outstanding work and charge each finished turn to the same policy. */
function allowance(
  { root, store, run }: RunContext,
  policy: Policy,
  io: PhaseIo,
  {
    review,
    parallel,
    missing,
    step,
  }: {
    review: string
    parallel: number
    missing: number
    step: 'plan' | 'build'
  },
) {
  let limited: ReturnType<typeof limitProblem> = null
  const now = () => io.clock?.now() ?? Date.now()
  const usage = () => usageFor(policy, store, io.env, run, now())
  const left = (used = usage()) => ({
    tokens: Math.max(
      0,
      Math.min(
        policy.tokens.run - (used.current.tokens ?? 0),
        policy.tokens.day - (used.day.tokens ?? 0),
      ),
    ),
    seconds: Math.max(
      1,
      Math.min(policy.seconds.run - used.current.seconds, policy.seconds.day - used.day.seconds),
    ),
  })
  const reserved = left()
  // Together they may use what is left, so one that nobody could measure counts for its part.
  const part = Math.ceil(reserved.tokens / Math.min(parallel, missing))
  appendEvent(store, run.id, root, {
    type: 'headless.turn-started',
    step,
    review,
    angles: missing,
    reserved: { tokens: part, seconds: reserved.seconds },
  })
  const parts = new Map<string, number>()
  return {
    /** Why nothing more could start, when that is what ended the review. */
    limited: () => limited,
    mayStart(name: string) {
      const used = usage()
      limited = limitProblem(policy, used, now())
      if (limited) throw new CliError(limited.problem, 3, 'wl policy show')
      // What the others still work with is theirs, so together they cannot use more than what is left.
      const others = [...parts].reduce((sum, [own, tokens]) => sum + (own === name ? 0 : tokens), 0)
      const tokens = Math.max(1, Math.min(part, left(used).tokens - others))
      parts.set(name, tokens)
      return {
        tokens,
        limit: Math.min(
          patience(io.env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS),
          left(used).seconds * 1000,
        ),
      }
    },
    ended(angle: string, turn: AngleTurn) {
      const own = parts.get(angle) ?? part
      parts.delete(angle)
      appendEvent(store, run.id, root, {
        type: 'headless.turn',
        turn: turnOfAngle(review, angle, turn, own, step),
      })
    },
  }
}

/** A review that the end of the day cut goes on by itself, and keeps what was answered (#568). */
const spentStop = (
  slug: string,
  { problem, resumes }: NonNullable<ReturnType<typeof limitProblem>>,
  halt: (reason: 'limit', message: string, next: string) => Stop,
): Stop => ({
  ...halt(
    'limit',
    problem,
    resumes ? resumeText(slug, resumes) : 'Review wl policy show and the run cost.',
  ),
  ...(resumes ? { resumes } : {}),
})

/** Which angles gave no answer, with what the first of them said about it. */
function silence(angles: NonNullable<ReviewSession['angles']>) {
  const silent = silentOf(angles)
  const problem = silent.flatMap(({ turns }) => turns.at(-1)?.problem ?? [])[0]
  return `No answer from ${silent.map(({ angle }) => angle).join(', ')}.${problem ? ` ${problem}` : ''}`
}

/** A client that could not work at all is not a review that went wrong. */
const silentProject = (angles: NonNullable<ReviewSession['angles']>) => {
  const project = silentOf(angles).flatMap(({ turns }) => turns.at(-1)?.project ?? [])[0]
  return project ? { project } : {}
}

/** Reviews the spec of a run before its approval (#527). Returns why it has to stop, if it does. */
export async function reviewSpecFromAngles(
  { context, policy, given }: { context: RunContext; policy: Policy; given: Given },
  io: PhaseIo,
): Promise<Stop | null> {
  const { root, store, run } = context
  const { slug } = run
  const halt = (reason: Stop['reason'], message: string, next?: string): Stop => ({
    ...{ reason, step: 'plan' },
    message: `The review of the spec did not finish, and nothing was approved. ${message}`,
    next: next ?? `Run wl run ${slug} to go on with it.`,
  })
  const release = takeRepositoryTask(store, root, `review of plan:${slug}`)
  if (!release) return halt('refused', 'Another review of this spec is running.')
  let turns: ReturnType<typeof allowance> | undefined
  try {
    const checked = checkedText(context)
    const plan = specPlan(context, io.env, given, levelOf(context, checked.text))
    requireAngles(plan, 'plan')
    if (plan.angles.length) requireClients(angleNeeds(plan, 'plan'), io.env, 'wl run <slug>', root)
    const { gate, used = 0 } = run.planReviews ?? {}
    const { record } = await reviewPlanRound(context, checked, {
      ...{ io, plan, unattended: true, alone: decidesAlone(policy, context, io.env) },
      mayStart: (name) => turns?.mayStart(name),
      ended: (angle, turn) => turns?.ended(angle, turn),
      starting(opened, missing) {
        turns = allowance(context, policy, io, {
          ...{ review: opened.id, parallel: plan.parallel, missing: missing.length, step: 'plan' },
        })
        announceStart(
          io,
          run,
          'Plan review',
          plan.angles.map(({ angle, choice }) => `${angle.name} ${choiceName(choice)}`),
        )
        const first = startersOf(opened.angles ?? []).length
        io.err(
          `${slug}, review of the spec from ${first} ${first === 1 ? 'angle' : 'angles'}${gate ? `, round ${used + 1} of ${gate.rounds}` : ''}.`,
        )
        for (const line of [
          ...choiceLines(
            plan.angles.map(({ angle, choice }) => ({ angle: angle.name, choice })),
            plan.refuter,
          ),
          ...waitingLine(first < missing.length ? (opened.angles ?? []) : []),
          ...plan.skipped.map(({ angle, reason }) => `  ${angle}  not needed: ${reason}`),
        ])
          io.err(line)
      },
    })
    const angles = record.angles ?? []
    return angles.every(answered)
      ? null
      : { ...halt('client', silence(angles)), ...silentProject(angles) }
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    const limited = turns?.limited()
    return limited ? spentStop(slug, limited, halt) : halt('refused', error.message, error.next)
  } finally {
    release()
  }
}

/** The questions of the review of a spec, which its plan started with. */
export const specPlan = (
  { root, store, run }: Pick<RunContext, 'root' | 'store' | 'run'>,
  env: NodeJS.ProcessEnv,
  given: Given,
  level?: ReturnType<typeof levelOf>,
): AnglePlan => {
  const names = run.planReviews?.gate?.angles.map(({ angle }) => angle)
  // An answer resumes a run without naming its client again, and it is not the one of the terminal.
  const client = run.headless?.steps?.plan.client
  return specAngles(root, store, env, {
    given: {
      ...(given.client ? { client: given.client } : {}),
      ...(given.model ? { model: given.model } : {}),
    },
    ...(names ? { names } : {}),
    ...(level ? { level } : {}),
    ...(client ? { client } : {}),
  })
}

interface RunAngles {
  context: RunContext
  policy: Policy
  /** The choices for the change that is about to be reviewed. */
  planFor(change: { base: string; paths: readonly string[] }, gate?: ReviewGate): AnglePlan
}

/** Reviews the committed build and records what counts. Returns why the run has to stop, if it does. */
export async function reviewFromAngles(
  { context, policy, planFor }: RunAngles,
  io: PhaseIo,
): Promise<Stop | null> {
  const { root, store, run } = context
  const { slug } = run
  const gate = heldGate(run)
  const halt = (reason: Stop['reason'], message: string, next = ''): Stop =>
    gate
      ? {
          ...{ reason, step: 'build' },
          message: `The review of the build did not finish, and nothing was committed. ${message}`,
          next: reason === 'limit' ? next : `Run wl run ${slug} to go on with it.`,
        }
      : reviewStop(slug, { reason, message, next, step: 'build' })
  const release = takeRepositoryTask(store, root, `review of run:${slug}`)
  if (!release) return halt('refused', 'Another review of this build is running.')
  let turns: ReturnType<typeof allowance> | undefined
  try {
    const reviewed = gate ? { change: checkedChange(context) } : committedChange(context)
    const { change: prepared, earlier } = { earlier: undefined, ...reviewed }
    if (gate?.qa && needsQa(run, treeOf(root, prepared.head))) {
      const releaseQa = takeRepositoryTask(store, root, 'acceptance readings')
      if (!releaseQa) return halt('refused', 'Another acceptance reading is running.')
      try {
        const report = await inspectBuild(
          context,
          io,
          { ...prepared, text: readRunFile(store, run.id, 'spec.md') ?? '' },
          (record, parallel, tests) => {
            turns = allowance(context, policy, io, {
              review: record.id,
              parallel,
              missing: record.criteria.length + record.readers + 1,
              step: 'build',
            })
            const readers = [choiceName(record)]
            if (tests) readers.push(choiceName(tests))
            announceStart(io, run, 'QA', readers, record.round)
            return turns
          },
        )
        for (const reader of qaReaders(report)) io.err(`  ${reader}`)
        const used = turns?.limited()
        if (used) return spentStop(slug, used, halt)
        if (report.state === 'unable')
          return halt(
            'refused',
            `QA could not run. ${report.notices.join(' ')} Restore the project environment and readers, then retry.`,
          )
        for (const entry of report.criteria)
          if (entry.status === 'cannot tell') io.err(`Unproven criterion: ${entry.criterion}`)
        io.err(`${slug}, QA ${report.state}, round ${report.round} of ${gate.qa.rounds}.`)
        return null
      } finally {
        releaseQa()
      }
    }
    const change = withPaths(root, prepared)
    const plan = planFor(change, gate)
    requireAngles(plan)
    if (plan.angles.length) requireClients(angleNeeds(plan), io.env, 'wl run <slug>', root)
    const opened = gate
      ? await openRound({ root, store, run, gate }, plan, change, editedAngles(root, change))
      : await openAngles({ root, store, plan }, change, {
          id: run.id,
          addressed: (run.modelReviews ?? []).map(({ id }) => id),
        })
    let review: ReviewSession = opened
    const missing = (opened.angles ?? []).filter((angle) => !answered(angle))
    if (missing.length) {
      turns = allowance(context, policy, io, {
        ...{ review: opened.id, parallel: plan.parallel, missing: missing.length, step: 'build' },
      })
      announceStart(
        io,
        run,
        'Review',
        plan.angles.map(({ angle, choice }) => `${angle.name} ${choiceName(choice)}`),
      )
      const first = startersOf(opened.angles ?? []).length
      io.err(
        `${slug}, review from ${first} ${first === 1 ? 'angle' : 'angles'}${gate ? `, round ${gate.used + 1} of ${gate.rounds}` : ''}.`,
      )
      for (const line of [
        ...choiceLines(
          plan.angles.map(({ angle, choice }) => ({ angle: angle.name, choice })),
          plan.refuter,
        ),
        ...waitingLine(first < missing.length ? missing : []),
      ])
        io.err(line)
      for (const { angle, reason } of plan.skipped) io.err(`  ${angle}  not needed: ${reason}`)
      review = await runAngles(
        {
          root,
          store,
          io,
          plan,
          gate,
          ...(earlier ? { earlier } : {}),
          mayStart: turns.mayStart,
          ended: turns.ended,
        },
        opened.id,
      )
    }
    // Nothing was needed for this change, and the record still has to say that it ended.
    else if (!opened.finished) review = await runAngles({ root, store, io, plan }, opened.id)
    const angles = review.angles ?? []
    const { state, scores } = resultOf(angles)
    if (state === 'incomplete')
      return { ...halt('client', silence(angles)), ...silentProject(angles) }
    if (gate) {
      recordRound({ root, store, run, gate }, review)
      return null
    }
    appendEvent(store, run.id, root, {
      type: 'headless.reviewed',
      review: review.id,
      commit: review.head,
      tree: treeOf(root, review.head),
      findings: countedFindings(angles),
      scores,
    })
    return null
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    const limited = turns?.limited()
    return limited ? spentStop(slug, limited, halt) : halt('refused', error.message, error.next)
  } finally {
    release()
  }
}
