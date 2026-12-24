// The review of an unattended build from several angles (#521). The angles run inside one step of the
// controller, and each turn is recorded like any other, so the policy counts it as it ends.
import { ADAPTERS } from '../../adapters/index.js'
import type { RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { CliError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import type { headlessStop, headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { ask, budgetProblem, type Policy, usageFor } from '../policy/policy.js'
import { choiceLines } from '../review/angle-lines.js'
import { editedAngles, openAngles, withPaths } from '../review/angles-command.js'
import type { ReviewGate } from '../review/gate.js'
import { heldGate } from '../review/held.js'
import { pinTree } from '../review/pinned.js'
import { openRound, recordRound, reviewBase } from '../review/round.js'
import { type AngleTurn, runAngles } from '../review/run-angles.js'
import { answered, countedFindings, resultOf } from '../review/score.js'
import { patience } from '../shared/clock.js'
import { headCommit, treeOf } from '../shared/git.js'
import { checkedTree } from '../state/project.js'
import type { ReviewSession } from '../state/reviews.js'
import { appendEvent, readRun, readRunFile, takeRepositoryTask } from '../state/store.js'
import type { Choice, Given } from './choice.js'
import { type AnglePlan, angleNeeds, anglePlan, requireAngles, requireClients } from './clients.js'
import { committedChange, personLines, reviewStop } from './review.js'

type Stop = Value<typeof headlessStop>
const LIMIT_MS = 10 * 60 * 1000

/** How the record of the run tells a turn of an angle. */
export function turnOfAngle(
  review: string,
  angle: string,
  turn: AngleTurn,
  /** What it counts for when its client keeps records and left none for this turn. */
  reserved: number,
): Value<typeof headlessTurn> {
  const { refutes, client, model, at, seconds, tokens, session, problem } = turn
  const unmeasured = tokens === null && Boolean(ADAPTERS[client]?.readSession)
  return {
    step: 'build',
    review,
    angle,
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
    ].join('\n'),
  }
}

export interface RunAngles {
  context: RunContext
  policy: Policy
  /** The choices for the change that is about to be reviewed. */
  planFor(change: { base: string; paths: readonly string[] }, gate?: ReviewGate): AnglePlan
}

/** Reviews the committed build and records what counts. Returns why the run has to stop, if it does. */
export async function reviewFromAngles(
  { context, policy, planFor }: RunAngles,
  io: Io,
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
  let limited: string | null = null
  try {
    const reviewed = gate ? { change: checkedChange(context) } : committedChange(context)
    const { change: prepared, earlier } = { earlier: undefined, ...reviewed }
    const change = withPaths(root, prepared)
    const plan = planFor(change, gate)
    requireAngles(plan)
    if (plan.angles.length) requireClients(angleNeeds(plan), io.env, 'wl run <slug>')
    const opened = gate
      ? await openRound({ root, store, run, gate }, plan, change, editedAngles(root, change))
      : await openAngles({ root, store, plan }, change, {
          id: run.id,
          addressed: (run.modelReviews ?? []).map(({ id }) => id),
        })
    let review: ReviewSession = opened
    const missing = (opened.angles ?? []).filter((angle) => !answered(angle))
    if (missing.length) {
      const usage = () => usageFor(policy, store, io.env, run)
      const left = (now = usage()) => ({
        tokens: Math.max(
          0,
          Math.min(
            policy.tokens.run - (now.current.tokens ?? 0),
            policy.tokens.day - (now.day.tokens ?? 0),
          ),
        ),
        seconds: Math.max(
          1,
          Math.min(policy.seconds.run - now.current.seconds, policy.seconds.day - now.day.seconds),
        ),
      })
      const reserved = left()
      // Together they may use what is left, so one that nobody could measure counts for its part.
      const part = Math.ceil(reserved.tokens / Math.min(plan.parallel, missing.length))
      appendEvent(store, run.id, root, {
        type: 'headless.turn-started',
        step: 'build',
        review: opened.id,
        angles: missing.length,
        reserved: { tokens: part, seconds: reserved.seconds },
      })
      io.err(
        `${slug}, review from ${missing.length} ${missing.length === 1 ? 'angle' : 'angles'}${gate ? `, round ${gate.used + 1} of ${gate.rounds}` : ''}.`,
      )
      for (const line of choiceLines(
        plan.angles.map(({ angle, choice }) => ({ angle: angle.name, choice })),
        plan.refuter,
      ))
        io.err(line)
      for (const { angle, reason } of plan.skipped) io.err(`  ${angle}  not needed: ${reason}`)
      review = await runAngles(
        {
          root,
          store,
          io,
          plan,
          ...(earlier ? { earlier } : {}),
          mayStart() {
            const now = usage()
            limited = budgetProblem(policy, now, false)
            if (limited) throw new CliError(limited, 3, 'wl policy show')
            return {
              limit: Math.min(
                patience(io.env, 'WHOLELOOP_REVIEW_MS', LIMIT_MS),
                left(now).seconds * 1000,
              ),
            }
          },
          ended: (angle, turn) =>
            appendEvent(store, run.id, root, {
              type: 'headless.turn',
              turn: turnOfAngle(opened.id, angle, turn, part),
            }),
        },
        opened.id,
      )
    }
    // Nothing was needed for this change, and the record still has to say that it ended.
    else if (!opened.finished) review = await runAngles({ root, store, io, plan }, opened.id)
    const angles = review.angles ?? []
    const { state, scores } = resultOf(angles)
    if (state === 'incomplete') {
      const silent = angles.filter((angle) => !answered(angle))
      const problem = silent.flatMap(({ turns }) => turns.at(-1)?.problem ?? [])[0]
      return halt(
        'client',
        `No answer from ${silent.map(({ angle }) => angle).join(', ')}.${problem ? ` ${problem}` : ''}`,
      )
    }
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
    return limited
      ? halt('limit', limited, 'Review wl policy show and the run cost.')
      : halt('refused', error.message, error.next)
  } finally {
    release()
  }
}
