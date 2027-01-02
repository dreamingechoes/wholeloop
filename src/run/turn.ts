// Take one native turn and measure what the client recorded in that turn through the cost reader.

import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentEnvironment } from '../agent/environment.js'
import { keepSession, openHome } from '../agent/records.js'
import { treeSnapshot } from '../build/tree.js'
import type { headlessTurn } from '../contracts/headless.js'
import type { Value } from '../contracts/schema.js'
import { measure } from '../cost/steps.js'
import { GUIDE_FILE } from '../guides/give.js'
import type { ClientAdapter } from '../install/adapter.js'
import { SKILLS, skillReadDirs, skillTraceRoots } from '../install/skills.js'
import { decidesAlone } from '../policy/decision.js'
import { openSummary, SUMMARY } from '../pr/summary.js'
import type { Io } from '../shared/io.js'
import { processStart } from '../shared/processes.js'
import type { NewEvent } from '../state/events.js'
import { appendEvent, readRun } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'
import { agentTurn } from './agent-turn.js'
import { MAX_LOOKS } from './correction.js'
import { EARLIER_BUILD } from './earlier-build.js'
import { stepLimits, withoutSessions } from './guard.js'
import { DELIVERED } from './interruption.js'
import { partUsed } from './part.js'
import { projectCommands } from './project-commands.js'
import { clientProblem, environmentProblem } from './project-problem.js'
import { silenceOf, silentText } from './silence.js'
import { type TurnBrief, turnBrief } from './turn-brief.js'
import { recordedBy } from './turn-line.js'
import { promptOf } from './turn-prompt.js'
import type { TurnRequest } from './turn-request.js'
import { turnEntries, usedTokens } from './turn-usage.js'
import { type Refusals, readRefusals, shortened, tolerated, turnVerdict } from './turn-verdict.js'
import { projectWorkFiles } from './work-files.js'

/** The files that the turn may change. */
function writesOf(
  { step, review, reply, policy, context: { work } }: TurnRequest,
  { spec, summary }: TurnBrief,
) {
  return review
    ? []
    : step === 'plan' && (!reply || (reply.question && reply.proposal !== 'accepted'))
      ? [spec]
      : step === 'build'
        ? policy.paths
            .flatMap((path) =>
              path === '.' ? [join(work, '**')] : [join(work, path), join(work, path, '**')],
            )
            .concat(policy.paths.includes('.') ? [] : [summary])
        : []
}

function readsOf({ step, review }: TurnRequest, brief: TurnBrief) {
  const { spec, summary, tracker, template, aim, feedback, handover, guideFile } = brief
  return review
    ? []
    : [
        spec,
        ...(step === 'build' ? [summary] : []),
        ...(tracker ? [tracker] : []),
        ...(template ? [template] : []),
        ...(aim ? [aim] : []),
        ...(feedback ? [feedback] : []),
        ...(handover ? [handover] : []),
        ...(guideFile ? [guideFile] : []),
      ]
}

/** Start the client and end it at the first refusal that needs somebody, or when its build moves up. */
async function runClient(
  request: TurnRequest,
  brief: TurnBrief,
  place: Place,
  invocation: ReturnType<ClientAdapter['headless']['start']>,
  restore: () => void,
  io: Io,
) {
  const { adapter, session, seconds, reserved, step, policy, context, review, reply, movesUp } =
    request
  const { root, work, store, run } = context
  const { alone, before } = brief
  const { environment, clientContext, traceContext, project } = place
  const record = (event: NewEvent) => appendEvent(store, run.id, root, event)
  let conversation = session?.id
  let looks = 0
  /** The turn was ended at a refusal, rather than by its client. */
  let cut = false
  /** A check has run, so each later line can be the one that says how it ended. */
  let checking = false
  let moved = false
  /** It used the tokens that were left, so the next turn is for when there are more. */
  let spent = false
  const used = partUsed(adapter, clientContext, { from: Date.now(), tokens: reserved.tokens })
  record({
    type: 'headless.turn-started',
    step,
    ...(review ? { review: review.record.id } : {}),
    reserved,
  })
  const result = await agentTurn(
    environment,
    {
      ...{ adapter, args: invocation.args, settings: invocation.env, env: io.env },
      ...{ root, store, work, id: run.id, home: run.id, slug: run.slug },
      marks: stepLimits(run.id, review ? 'review' : step, policy, reply?.id),
      limit: Math.max(1, seconds * 1000),
      silence: silenceOf(root, store, adapter),
    },
    (line) => {
      const observed = adapter.headless.trace(line, traceContext)
      if (observed.session && observed.session !== conversation) {
        conversation = observed.session
        if (environment) keepSession(store, adapter.id, conversation, clientContext.home)
        record({
          type: 'headless.conversation',
          conversation: { client: adapter.id, id: conversation },
        })
      }
      const refused = observed.commands.filter((entry) => entry.refused)
      const seen = refused.filter((entry) => tolerated(entry, project, alone, work)).length
      looks += seen
      cut ||= looks >= MAX_LOOKS || refused.length > seen
      checking ||= observed.commands.some(({ command }) => /\bwl check\b/.test(command))
      // Its next attempt would be one less for the model above.
      moved ||= checking && !cut && (movesUp?.() ?? false)
      cut ||= moved
      spent ||= !cut && used(conversation)
      cut ||= spent
      return (
        cut ||
        (observed.commands.some(({ command }) => command.startsWith('wl ')) &&
          readRun(store, run.id)
            .slice(before.length)
            .some(({ type }) => type === 'headless.refused'))
      )
    },
    (pid) => {
      const started = processStart(pid)
      record({ type: 'headless.client', pid, ...(started ? { process: started } : {}) })
    },
  ).finally(restore)
  return { result, cut, moved, spent }
}

/** Where the client runs, and how what it prints is read. */
function placeOf({ adapter, step, review, context }: TurnRequest, { spec }: TurnBrief, io: Io) {
  const { root, work, store, run } = context
  const project = projectCommands(work, step === 'build' && !review ? spec : undefined)
  const env = withoutSessions(io.env)
  const environment = agentEnvironment(root, env)
  const clientContext = environment
    ? openHome(store, run.id, adapter, { root, cwd: work })
    : { home: env.HOME || homedir(), env, root, cwd: work }
  const traceContext = {
    cwd: work,
    roots: [root, store, ...skillTraceRoots(adapter, clientContext)],
  }
  return { project, environment, clientContext, traceContext }
}

type Place = ReturnType<typeof placeOf>

const lastOf = (commands: readonly { command: string }[]) => {
  const last = commands.at(-1)?.command
  return last && shortened(last, 200)
}

/** The refused looks of a turn, as its report counts them. */
function looksOf(refusals: Refusals) {
  const { looked, refusedChecks, refusedStarts, refusedCommits, refusedScripts } = refusals
  return looked[0]
    ? {
        looks: {
          count: looked.length,
          first: shortened(looked[0].command, 300),
          ...(refusedChecks.length ? { checks: refusedChecks.length } : {}),
          ...(refusedStarts.length ? { starts: refusedStarts.length } : {}),
          ...(refusedCommits.length ? { commits: refusedCommits.length } : {}),
          ...(refusedScripts.length ? { scripts: refusedScripts.length } : {}),
        },
      }
    : {}
}

/**
 * Run one turn and tell what it did from the records, and not from its words. It decides nothing:
 * whether it changed files, was refused something or failed is for the caller. When its use cannot
 * be read, it counts as all that was reserved for it, so that no limit is passed unseen.
 */
export async function takeTurn(request: TurnRequest, io: Io) {
  const { adapter, model, session, reserved, step, policy, context, review, earlier, guide } =
    request
  const { root, work, store, run } = context
  const started = Date.now()
  const alone = decidesAlone(policy, context, io.env)
  // A plan and a review leave the source as it is.
  const kept = step === 'plan' || review ? treeSnapshot(work) : undefined
  const rootTree = work !== root ? treeSnapshot(root) : undefined
  const brief = turnBrief(request, alone, io)
  const { before, resultByPolicy } = brief
  const place = placeOf(request, brief, io)
  const { project, environment, clientContext, traceContext } = place
  const invocation = adapter.headless.start({
    prompt: promptOf(request, brief, io),
    skills: Object.keys(SKILLS),
    model: model ?? undefined,
    session: session?.id,
    writes: writesOf(request, brief),
    reads: readsOf(request, brief),
    readDirs: skillReadDirs(adapter, clientContext),
    cwd: work,
  })
  if (step === 'build' && !review) openSummary(join(workFolder(root, run.slug), SUMMARY))
  const restore = projectWorkFiles(context, step === 'plan', review?.record.folder, {
    ...(earlier === undefined ? {} : { [EARLIER_BUILD]: earlier }),
    ...(guide ? { [GUIDE_FILE]: `${guide.text}\n` } : {}),
  })
  const {
    result,
    cut,
    moved: movedBefore,
    spent,
  } = await runClient(request, brief, place, invocation, restore, io)
  const observed = adapter.headless.trace(result.output, traceContext)
  const native = observed.session || session?.id
  const ended = Date.now()
  const records = readRun(store, run.id).slice(before.length)
  const entry = native ? { client: adapter.id, id: native } : undefined
  const inTurn = await turnEntries(adapter, native, clientContext, { from: started, to: ended })
  const measured = inTurn && usedTokens(inTurn)
  const failure = observed.error ?? result.error
  const unable = result.unavailable
    ? environmentProblem(environment)
    : failure && !cut && !result.silent && result.error !== 'client timed out'
      ? clientProblem(adapter, failure, result.output)
      : undefined
  // Counting nothing would let the policy be exceeded unseen, so the turn counts all it had. A client
  // that could not work is the exception: it would end the day for every other task (#549).
  const tokens = measured
    ? measure(inTurn, { from: started, to: ended + 1 }).tokens.output
    : unable
      ? 0
      : inTurn && reserved.tokens
  const refusals = readRefusals(observed.commands, project, alone, work)
  const delivered = review
    ? Boolean(review.current()?.finished)
    : records.some(({ type }) => DELIVERED[step].includes(type))
  const { denied, ignored, moved, correction } = turnVerdict(request, {
    ...{
      refusals,
      records,
      delivered,
      resultByPolicy: Boolean(resultByPolicy),
      moved: movedBefore,
    },
    failed: Boolean(result.error || observed.error),
  })
  const report: Value<typeof headlessTurn> = {
    step,
    ...(review ? { review: review.record.id } : {}),
    at: new Date(started).toISOString(),
    seconds: Math.max(1, Math.ceil((ended - started) / 1000)),
    tokens,
    ...(inTurn && !measured && !unable ? { allowance: true as const } : {}),
    inputTokens: inTurn?.find(({ role, usage }) => role === 'agent' && usage)?.usage?.input ?? null,
    recorded: recordedBy(records),
    ...(observed.message && !delivered ? { message: shortened(observed.message) } : {}),
    ...(denied ? { denied: shortened(denied, 300) } : {}),
    ...looksOf(refusals),
    ...(ignored[0] && !denied
      ? { reads: { count: ignored.length, first: shortened(ignored[0].command, 300) } }
      : {}),
    ...(request.correction ? { corrected: true as const } : {}),
    ...(entry ? { session: entry } : {}),
    client: adapter.id,
    model: model ?? null,
    ...(environment ? { environment: environment.location } : {}),
    ...(result.silent ? { silent: result.silent.seconds } : {}),
  }
  return {
    report,
    // Ending a turn that had reached its step is not a failure of its client.
    error:
      result.unavailable?.message ?? observed.error ?? (cut && !denied ? undefined : result.error),
    timeout: result.error === 'client timed out',
    silent: result.silent && silentText(result.silent.seconds, lastOf(observed.commands)),
    project: unable,
    /** The build goes on with the model of the next level. */
    movesUp: moved && !denied,
    /** It was ended because it used its part. What is left decides whether another starts. */
    spent: spent && !denied,
    changedCheckout: Boolean(kept?.changed() || rootTree?.changed()),
    refusal: records.find(({ type }) => type === 'headless.refused'),
    denied,
    correction,
  }
}
