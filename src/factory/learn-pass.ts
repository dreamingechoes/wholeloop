// Decides after a release when the numbers are clear, and leaves the doubtful ones with the person
// (#648). It reads through wl learn, which records what it saw before anything is decided.

import type { checkpoint } from '../contracts/checkpoints.js'
import type { Value } from '../contracts/schema.js'
import { checkpointPlan, checkpointProgress } from '../learn/checkpoints.js'
import { decisionDue, successIn } from '../learn/decision-due.js'
import { prepareFlagRemoval, rolloutReachedFull } from '../learn/follow-up.js'
import { CHECKPOINT_NOTES, checkpointNotes } from '../learn/impact.js'
import { learn } from '../learn/learn.js'
import { sendNextTask } from '../learn/next-task.js'
import { type Verdict, verdictOf } from '../learn/verdict.js'
import { keptPoints, laterProof } from '../policy/later.js'
import { activePolicy, type Policy, policyForRun } from '../policy/policy.js'
import { writeReleaseSection } from '../release/sections.js'
import { countsFrom, holdsBack } from '../seen/record.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { findRun, isSound, readableRuns } from '../state/runs.js'
import { appendEvent, readRepositoryState, writeRepositoryState } from '../state/store.js'
import { takenByFactory } from './escalation.js'
import { lastLook } from './last-look.js'
import { cause, type Factory } from './pass.js'
import type { Notice } from './tell.js'

type Place = Pick<Factory, 'root' | 'store' | 'io' | 'notes'>
type Checkpoint = Value<typeof checkpoint>
type Seen = Record<string, { at: string; reason?: string }>
/** A source can have its numbers later than the date, and asking at every pass would only cost. */
const LOOK_AGAIN_MS = 24 * 60 * 60_000
const iso = (at: number) => new Date(at).toISOString()
const seenIn = (store: string, root: string) =>
  (readRepositoryState(store, 'learning', root) ?? {}) as Seen

/** How many attempts in a row a policy already asked for, back from this change. */
function attemptsBefore(run: RunState, runs: readonly RunState[]): number {
  let count = 0
  for (let now: RunState | undefined = run; now?.after?.decision === 'iterate'; ) {
    const before: string = now.after.run
    now = runs.find(({ id }) => id === before)
    if (!now?.laterDecisions?.some(({ point, replaced }) => point === 'learn' && !replaced)) break
    count += 1
  }
  return count
}

/** What wl learn says and records when somebody runs it. */
async function reading(io: Io, slug: string) {
  const out: string[] = []
  const err: string[] = []
  const quiet: Io = {
    ...io,
    unattended: true,
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
  }
  const code = await learn(slug, { 'no-wait': true, json: true }, quiet)
  if (code !== 0) throw new Error(err.join('\n') || `wl learn ended with ${code}.`)
  return JSON.parse(out.join('\n')) as {
    success: Checkpoint['success']
    errors?: { errors: unknown[]; state: string }
  }
}

async function decide(place: Place, grant: Policy, run: RunState, now: number): Promise<string> {
  const { root, store, io, notes } = place
  const runs = readableRuns(store, root).filter(isSound)
  const progress = checkpointProgress(store, run, runs, now)
  const { days, plan } = checkpointPlan(store, run)
  const seen = await reading(io, run.slug)
  const fresh = findRun(store, root, run.slug) ?? run
  // The person can decide, or take the grant away, while the numbers are read.
  if (fresh.learned) return `${run.slug} was decided by the person.`
  if (activePolicy(store, root).id !== grant.id) return `The policy changed before ${run.slug}.`
  const next = progress?.next
  const point =
    next && fresh.checkpoints?.history.find(({ day, decision }) => day === next.day && !decision)
  const last = !next || !days.some((day) => day > next.day)
  const record = (checkpoint: Checkpoint, decision: Checkpoint['decision'], note: string) =>
    appendEvent(store, run.id, root, {
      type: 'learn.checkpoint',
      checkpoint: { ...checkpoint, decision, note },
    })
  // An earlier date is a reading, whatever it says.
  if (point && !last) {
    record(point, 'continue', 'Read by the policy. The decision is at the last checkpoint.')
    return `Read ${run.slug} at D+${point.day}. The next reading decides.`
  }
  const verdict: Verdict = seen.errors?.errors.length
    ? { person: 'there are new errors since its release' }
    : !next && plan.metrics.length
      ? { person: 'its plan has no date for reading its numbers' }
      : seen.errors && seen.errors.state !== 'read'
        ? { person: 'the errors since its release could not be read' }
        : verdictOf(point ?? { impact: [], success: seen.success })
  if ('person' in verdict) throw new Doubt(verdict.person)
  const { decision, evidence } = verdict
  if (decision === 'keep' && fresh.rollout && !rolloutReachedFull(fresh))
    throw new Doubt('its rollout did not reach everybody')
  const { iterations = 0, followUps } = grant.learn ?? {}
  if (decision === 'iterate' && attemptsBefore(run, runs) >= iterations)
    throw new Doubt(
      `it had ${iterations} ${iterations === 1 ? 'attempt' : 'attempts'} in a row. ${evidence.replace(/\.$/, '')}`,
    )
  if (point) record(point, decision, evidence)
  appendEvent(store, run.id, root, {
    type: 'learn.recorded',
    ...{ decision, note: evidence, success: point?.success ?? seen.success },
    ...(point?.impact.length ? { impact: point.impact } : {}),
    policy: laterProof(grant, 'learn', { evidence }),
  })
  const decided = findRun(store, root, run.slug) ?? run
  if (decided.checkpoints)
    writeReleaseSection(
      store,
      run.id,
      run.slug,
      CHECKPOINT_NOTES,
      checkpointNotes(decided.checkpoints.history),
    )
  if (decision === 'keep' && followUps)
    await prepareFlagRemoval({ root, store, run: decided }, io.env)
  if (decision !== 'keep' && !followUps)
    notes.push(
      `${run.slug}: the next task is ready. Send it with wl learn ${run.slug} --next-task.`,
    )
  return `Decided ${decision} for ${run.slug}, by the policy.`
}

/** The numbers do not decide, so the person does. */
class Doubt extends Error {}

/** The task that a decision of the policy asks for, in the same pass or in the next one that can. */
async function follow({ root, store, io, notes }: Place, grant: Policy, slug: string, now: number) {
  const run = findRun(store, root, slug)
  if (!run?.learned?.policy || run.learned.decision === 'keep' || run.nextTask?.url) return []
  try {
    const { url, note } = await sendNextTask({ root, store }, slug, io.env, now, {
      ...(grant.task ? { task: grant.task } : {}),
      look: () => lastLook({ root, store }, grant, 'task'),
    })
    if (note) notes.push(`${slug}: ${note}`)
    return [`The next task of ${slug} is ${url}.`]
  } catch (error) {
    notes.push(`${slug}: ${cause(error)} The next pass looks for its task before it tries again.`)
    return []
  }
}

/**
 * Decide about each release whose day has come. A doubt goes to the person once, and the numbers
 * are looked at again later.
 */
export async function learnPass(place: Place, grant: Policy, now: number) {
  const { root, store, notes } = place
  const found = { said: [] as string[], notices: [] as Notice[] }
  if (!grant.learn || keptPoints(root, store).includes('learn')) return found
  const runs = readableRuns(store, root).filter(isSound)
  const hasSuccess = successIn(store)
  const kept = seenIn(store, root)
  const since = countsFrom(store, root)
  const next: Seen = {}
  for (const run of runs) {
    const mine = run.kind === 'change' && !run.partOf && takenByFactory(run)
    if (!mine || !policyForRun(grant, run).learn) continue
    if (run.phase === 'released' && !holdsBack(run, ['merge', 'release'], since)) {
      const progress = checkpointProgress(store, run, runs, now)
      const due = progress ? progress.next?.ready : decisionDue(run, runs, hasSuccess)
      if (!due) continue
      let seen = kept[run.id]
      if (!seen || now - Date.parse(seen.at) >= LOOK_AGAIN_MS)
        try {
          found.said.push(await decide(place, grant, run, now))
          seen = undefined
        } catch (error) {
          const reason = error instanceof Doubt ? error.message : undefined
          seen = { at: iso(now), ...(reason ? { reason } : {}) }
          if (!reason) notes.push(`${run.slug}: ${cause(error)}`)
        }
      if (seen) next[run.id] = seen
      if (seen?.reason)
        found.notices.push({
          key: `learn ${run.id} ${seen.reason}`,
          text: `The policy does not decide about ${run.slug}: ${seen.reason}.`,
          next: `wl learn ${run.slug}`,
        })
    }
    if (grant.learn.followUps) found.said.push(...(await follow(place, grant, run.slug, now)))
  }
  if (JSON.stringify(next) !== JSON.stringify(kept))
    writeRepositoryState(store, 'learning', root, next)
  return found
}
