// The one comment that a run leaves on its tracker item. An interrupted call may have arrived, so it is
// sent again only by a command that looks for its key before it writes (#689).
import { agreedLines } from '../plan/proposal.js'
import { endpoint } from '../run/stage.js'
import { lastSeen, lostAnswer, notLookedAt, record } from '../seen/record.js'
import { runCommand } from '../shared/process.js'
import type { RunState } from '../state/run-state.js'
import { findRun, isSound, readableRuns } from '../state/runs.js'
import { appendEvent, readRun, takeRepositoryTask } from '../state/store.js'
import { onTracker } from './claims.js'
import { takenByFactory } from './escalation.js'
import { lastLook } from './last-look.js'
import { cause, type Factory } from './pass.js'

/** How many times one comment may be sent. */
const SENDS = 2
const ANSWER_MS = 30_000
const CUT = 'wl ended before its command did'

/** When the comment of a run was sent, each time. */
const sendsOf = (store: string, run: string) =>
  readRun(store, run).flatMap((event) =>
    event.type === 'factory.commented' && event.state === 'attempted' ? [Date.parse(event.at)] : [],
  )

async function send(factory: Factory, slug: string) {
  const { root, store, io, authorized } = factory
  const run = findRun(store, root, slug)
  // A proposal is not an item of the tracker, so there is nothing to comment on.
  if (!run || !onTracker(run) || run.trackerComment === 'sent') return
  // It has one comment, and the end of a day is not where the work ended.
  if (run.headless?.stop?.resumes && !run.factoryStop) return
  // What was agreed goes in that comment, so it waits until something is.
  if (run.criteria && !run.specHash) return
  const { current, comment } = authorized()
  if (!current.comment || !comment) return
  const sends = sendsOf(store, run.id)
  // One that was lost before this grant is old news on the task by now.
  const again = comment.repeatable && (sends.at(-1) ?? 0) >= Date.parse(current.grantedAt)
  if (sends.length && !(again && sends.length < SENDS)) return
  if (lastLook(factory, current, 'comment')) return
  const next = run.factoryStop?.next ?? run.headless?.stop?.next ?? 'Review the recorded run.'
  // Reserve the attempt before sending it, so that an interruption still counts.
  appendEvent(store, run.id, root, { type: 'factory.commented', state: 'attempted' })
  const text = [
    `${run.slug}: ${endpoint(run)}.`,
    ...(run.pr ? [`Pull request: ${run.pr.url}`] : []),
    `Next: ${next}`,
    ...(run.criteria ? ['', ...agreedLines(run.criteria)] : []),
  ].join('\n')
  const { exitCode } = await runCommand(comment.source, {
    cwd: root,
    timeoutMs: ANSWER_MS,
    env: {
      ...io.env,
      WHOLELOOP_TASK_ID: run.tracker.id,
      WHOLELOOP_TASK_URL: run.tracker.url,
      WHOLELOOP_TASK_COMMENT: text,
      WHOLELOOP_TASK_KEY: `${run.id}:comment`,
    },
  })
  appendEvent(store, run.id, root, {
    type: 'factory.commented',
    state: exitCode === 0 ? 'sent' : 'unconfirmed',
  })
  record({ root, store, run: run.id }, notLookedAt('comment', run.tracker.id, exitCode === 0))
}

/** Leave the run's single comment on its tracker item, when the policy allows one. */
export async function finishComment(factory: Factory, slug: string) {
  const { root, store } = factory
  const run = findRun(store, root, slug)
  if (!run || run.trackerComment === 'sent') return
  // An attempt that is still running in another process has not lost its answer.
  const release = takeRepositoryTask(store, root, `comment ${run.id}`)
  if (!release) return
  try {
    await send(factory, slug)
  } finally {
    release()
  }
}

/** A comment whose answer was lost with the process, and that nothing will send again. */
function lostComment({ root, store }: Factory, id: string, since: string) {
  const release = takeRepositoryTask(store, root, `comment ${id}`)
  if (!release) return
  try {
    const run = readableRuns(store, root)
      .filter(isSound)
      .filter(onTracker)
      .find((one) => one.id === id)
    if (run?.trackerComment !== 'attempted' || lastSeen(run, 'comment')) return
    if ((sendsOf(store, id).at(-1) ?? 0) < Date.parse(since)) return
    lostAnswer({ root, store, run: id }, { action: 'comment', asked: run.tracker.id }, CUT)
  } finally {
    release()
  }
}

/** The work ended while the factory was stopped, so its comment was left for later (#705). */
function leftComment(store: string, run: RunState, since: string): boolean {
  if (run.trackerComment || !takenByFactory(run)) return false
  if (!(run.factoryStop ?? run.headless?.stop) || run.updatedAt < since) return false
  return readRun(store, run.id).some(
    ({ type, at }) =>
      (type === 'headless.stopped' || type === 'factory.stopped') &&
      Date.parse(at) >= Date.parse(since),
  )
}

/** Send what was left, and again each comment whose answer was lost when its command can tell that it is there. */
export async function repeatComments(factory: Factory) {
  const { root, store, authorized, notes } = factory
  try {
    const { current, comment } = authorized()
    if (!current.comment || !comment) return
    for (const run of readableRuns(store, root).filter(isSound)) {
      const { id, slug, trackerComment } = run
      if (leftComment(store, run, current.grantedAt)) await finishComment(factory, slug)
      if (!trackerComment || trackerComment === 'sent') continue
      if (comment.repeatable) await finishComment(factory, slug)
      lostComment(factory, id, current.grantedAt)
    }
  } catch (error) {
    // A comment never stops the work.
    notes.push(`The comments were not looked at: ${cause(error)}`)
  }
}
