// The start of a run, or its return after a stop: it records that it goes on, removes what a turn left
// behind, and gives the words of the person to the session that asked for them.
import { AgentEnvironmentError, agentEnvironment } from '../agent/environment.js'
import { endLeftovers } from '../agent/turn.js'
import { answerTo, refusedStop } from '../plan/proposal.js'
import { ask } from '../policy/policy.js'
import { pullRequest } from '../pr/open.js'
import { endLeft, leftLine } from '../state/running.js'
import { newRunId, takeRepositoryTask } from '../state/store.js'
import type { Admitted, Before } from './admission.js'
import { choiceOf, type Drive, record, type Talk } from './driving.js'
import { environmentProblem } from './project-problem.js'
import { isQuestion } from './reply.js'
import { hostStop, needsPerson, type Stop, stop } from './stops.js'

function started({ root, store, options, choices, ...drive }: Drive) {
  const run = { root, store, run: drive.run }
  const admit =
    takeRepositoryTask(store, root, 'headless admission') ??
    ask('Another run is being admitted. Try again.')
  if (options.answer !== undefined) record(run, { type: 'factory.resumed', answer: options.answer })
  try {
    const { client, model, steps } = choices
    record(run, { type: 'headless.started', client, model, steps })
  } finally {
    admit()
  }
}

/**
 * The session that goes on. One that met a refusal remembers it and tries the same read another way,
 * so a run that comes back after it starts a new one once the person has dealt with the cause.
 */
function sessionOf(drive: Drive, { last, stop: prior, interrupted, inUse }: Before) {
  const { run } = drive
  const continues =
    last?.session &&
    last.step !== 'pull request' &&
    !last.review &&
    last.session.client === choiceOf(drive, last.step, run)?.client &&
    // The model that a build moved up from had another conversation.
    !(last.step === 'build' && run.headless?.movedUp && last.at < run.headless.movedUp.at) &&
    prior?.reason !== 'refused' &&
    // A command that the limit refused in the turn reads like any other refusal to its session.
    !(prior?.reason === 'limit' && last.refused) &&
    (!interrupted || inUse)
  return continues ? last.session : undefined
}

/** Records the words before the turn that reads them. Refused criteria end the run here. */
function hear(drive: Drive, talk: Talk, text: string, prior: Stop | undefined): Stop | null {
  const { run, events, slug } = drive
  if (!talk.session) return null
  const said = prior?.proposal && answerTo(text, prior.proposal === 'question')
  const shown = events
    .slice()
    .reverse()
    .find((event) => event.type === 'plan.checked')
  const fingerprint =
    prior?.step === 'build'
      ? (run.lastCheck?.after ?? run.lastCheck?.tree)
      : shown?.type === 'plan.checked'
        ? shown.approvalHash
        : undefined
  talk.reply = {
    id: newRunId('reply'),
    text,
    question: Boolean(prior && isQuestion(prior)),
    ...(said && said !== 'refused' ? { proposal: said } : {}),
  }
  record(drive, {
    type: 'headless.replied',
    id: talk.reply.id,
    text,
    conversation: talk.session,
    ...(fingerprint ? { fingerprint } : {}),
  })
  if (said !== 'refused') return null
  const { message, next, proposal } = refusedStop(run)
  return { ...needsPerson(slug, 'plan', message, next), proposal }
}

/**
 * Record that the run goes on and prepare what the first turn needs. It can still stop here, when
 * the host or the environment does not answer.
 */
export async function begin({ drive, before, unread }: Admitted): Promise<Talk | Stop> {
  const { slug, root, store, io, run, options, grant } = drive
  const { last } = before
  started(drive)
  if (unread) return hostStop(unread)
  try {
    // What a turn left when it could not be removed goes before anything else, also when no turn follows.
    await endLeftovers(root, store, run.id, io.env)
  } catch (error) {
    if (!(error instanceof AgentEnvironmentError)) throw error
    return {
      ...stop('client', error.message, error.next ?? `continue with wl run ${slug}.`),
      project: environmentProblem(agentEnvironment(root, io.env)),
    }
  }
  // What may still be at work in this checkout could change it behind the next turn.
  const left = (await endLeft(store, io.env)).find(({ record }) => record.run === run.id)
  if (left)
    return needsPerson(
      slug,
      last?.step ?? (run.specHash ? 'build' : 'plan'),
      leftLine(left),
      `when it has ended, continue with wl run ${slug}.`,
    )
  const talk: Talk = {
    session: sessionOf(drive, before),
    about: last?.review ? 'review' : last?.step,
    refusedReads: 0,
    approving: false,
  }
  if (before.ready && run.committedTree) {
    record(drive, {
      type: 'policy.reviewed',
      review: { tree: run.committedTree, findings: [], heard: 'no session' },
    })
    if (!grant.points.includes('ready'))
      await pullRequest([slug, '--ready', '--no-wait'], { ...io, out() {}, err() {} })
    talk.session = undefined
  }
  if (!options.reply || before.ready) return talk
  return hear(drive, talk, options.reply, before.stop) ?? talk
}
