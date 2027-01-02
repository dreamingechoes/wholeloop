// Follows the rollouts that a policy may move (#647). A step needs every number of its plan, read now by
// a command, and counts only when the flag says the new percentage. Going back is decided on the same
// numbers, needs no waiting, and stops the factory.
import { loadRun } from '../build/context.js'
import type { exposeGrant } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import { hostFor } from '../hosts/index.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { readMetrics } from '../metrics/read.js'
import { readOutcome } from '../outcome/document.js'
import { initiativeComplete } from '../plan/initiative.js'
import { baselineProblem, readPrdFields } from '../plan/prd-fields.js'
import { derivedExit, stepNumbers } from '../plan/rollout-steps.js'
import { keptPoints, laterProof } from '../policy/later.js'
import type { Policy } from '../policy/policy.js'
import { releasePlan } from '../release/launch.js'
import { writeReleaseSection } from '../release/sections.js'
import { criteriaFor, preventsWidening } from '../rollout/criteria.js'
import { flagChange, readExposure } from '../rollout/exposure.js'
import { messagesFor } from '../rollout/messages.js'
import { ROLLOUT_NOTES, rolloutNotes } from '../rollout/notes.js'
import {
  type PendingRollout,
  type RolloutState,
  rolloutDue,
  rolloutPersonPeriod,
  wentBack,
} from '../rollout/state.js'
import { windowHours } from '../rollout/window.js'
import { countsFrom, flagSeen, holdsBack, lastSeen, record } from '../seen/record.js'
import { type ActionSeen, seenLine } from '../seen/words.js'
import { runCommand } from '../shared/process.js'
import { oneLine } from '../shared/text.js'
import { readIntake } from '../state/intake.js'
import type { RunState } from '../state/run-state.js'
import { isSound, readableRuns } from '../state/runs.js'
import {
  appendEvent,
  newRunId,
  readRepositoryState,
  readRun,
  writeRepositoryState,
} from '../state/store.js'
import { lastLook } from './last-look.js'
import { cause, type Factory } from './pass.js'
import { factoryPreference } from './settings.js'
import type { Notice } from './tell.js'

type Place = Pick<Factory, 'root' | 'store' | 'io' | 'usage' | 'notes'>
type Granted = Value<typeof exposeGrant>['flags'][number]
type Criterion = RolloutState['criteria'][number]
type Context = Omit<ReturnType<typeof loadRun>, 'run'> & { run: RunState }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const CHANGE_MS = 2 * MINUTE
const ANSWER_MS = 20_000
/** The command says with this code that the flag is not where wl read it, as the one of a card does. */
const ELSEWHERE = 3
const iso = (at: number) => new Date(at).toISOString()
const recordedPercent = ({ steps }: RolloutState) => steps.at(-1)?.exposure.percent ?? 0

/** A value or a check that the person gave. The words always and none are of the plan. */
const declared = ({ evidence, value, note }: Criterion) =>
  evidence === 'declared by the person' && Boolean(value ?? note)

/** Whether the flag was read somewhere above, from where lowering it is right. */
const above = (
  exposure: RolloutState['exposure'],
  { percent }: { percent: number },
): exposure is RolloutState['exposure'] & { percent: number } =>
  exposure.percent !== null && exposure.percent > percent

/** A number as the record keeps it, with where it came from. */
const numberLine = ({ kind, text, value, evidence }: Criterion) =>
  `${kind}: ${text}${value ? ` (${value})` : ''}, ${evidence}`

/** What the policy could not take back yet. The factory waits for it, and says so by itself. */
const owedBack = ({ pending }: RolloutState) =>
  pending?.policy && pending.decision === 'rollback' ? pending : null

/** Why nothing new starts after a change that did harm. The person says when the factory goes on. */
export function rolloutPause(runs: readonly RunState[], store: string, root: string) {
  const after = readIntake(store, root).after ?? ''
  for (const { slug, rollout } of runs) {
    if (!rollout) continue
    const { flag, held } = rollout
    const pending = owedBack(rollout)
    if (pending)
      return {
        kind: 'repeated' as const,
        message: `${flag} has to go back to ${pending.percent}%, and it is not there yet. ${pending.note}${held ? ` ${held.reason}` : ''}`,
        next: `Take it to ${pending.percent}% and run wl rollout ${slug} --applied, or turn it off and run wl rollout ${slug} --decision rollback --note "<why>".`,
      }
    const back = wentBack(rollout)
    if (back && back.at >= after)
      return {
        kind: 'repeated' as const,
        message: `The policy took ${flag} back to ${back.exposure.percent}%. ${back.note}`,
        next: `Look at it with wl rollout ${slug}. The factory goes on with wl factory start.`,
      }
  }
  return undefined
}

/** What each rollout waits for the person with, for as long as it does. */
export const heldNotices = (runs: readonly RunState[]): Notice[] =>
  runs.flatMap(({ id, slug, rollout }) =>
    rollout?.held && !owedBack(rollout)
      ? [
          {
            key: `rollout ${id} ${rollout.held.reason}`,
            text: `${slug}: ${rollout.held.reason}`,
            next: rollout.held.next,
          },
        ]
      : [],
  )

const readAt = (store: string, root: string) =>
  (readRepositoryState(store, 'rollouts', root) ?? {}) as Record<string, string>

class Follow {
  private state: RolloutState
  private readonly updates: number

  constructor(
    private readonly place: Place,
    private readonly grant: Policy,
    private readonly given: Granted,
    private readonly context: Context,
    private readonly plan: ReturnType<typeof releasePlan>,
    private readonly binding: Binding,
    private readonly now: number,
  ) {
    this.state = context.run.rollout as RolloutState
    this.updates = this.recorded()
  }

  private recorded() {
    const { store, run } = this.context
    return readRun(store, run.id).filter(({ type }) => type === 'rollout.updated').length
  }

  private written = 0
  /** The person can decide in another terminal while a number is read. Their decision goes first. */
  private save(next: RolloutState, evidence?: string): boolean {
    const { root, store, run } = this.context
    if (this.recorded() !== this.updates + this.written) return false
    appendEvent(store, run.id, root, {
      type: 'rollout.updated',
      rollout: next,
      ...(evidence ? { policy: laterProof(this.grant, 'expose', { evidence }) } : {}),
    })
    this.written += 1
    this.state = next
    const title = this.plan.spec.title || run.slug
    writeReleaseSection(store, run.id, title, ROLLOUT_NOTES, rolloutNotes(next))
    return true
  }

  private hold(reason: string, next = `wl rollout ${this.context.run.slug}`) {
    if (this.state.held?.reason === reason) return null
    this.save({ ...this.state, held: { at: iso(this.now), reason, next } })
    return null
  }

  private free() {
    if (!this.state.held) return
    const { held: _held, ...rest } = this.state
    this.save(rest)
  }

  private read(purpose: string) {
    const { store, run } = this.context
    const history = readRun(store, run.id)
    return readExposure(this.context, this.binding, history, this.place.io, purpose)
  }

  /**
   * Runs the command that the person read, and believes only what the flag says after it. Whoever calls
   * this has just read the flag at `from`, and nothing goes between the two.
   */
  private async apply(pending: PendingRollout, from: number, tries = 2): Promise<string | null> {
    const { root, io, notes } = this.place
    const refused = lastLook(
      this.place,
      this.grant,
      pending.decision === 'rollback' ? 'flag back' : 'flag',
    )
    if (refused) {
      notes.push(`${this.state.flag} was not taken to ${pending.percent}%. ${refused}.`)
      return null
    }
    // A new grant can have another command, and only the one that the person read last runs.
    const change = flagChange(this.state.flag, pending.percent, this.binding, from)
    const result = await runCommand(change, {
      cwd: root,
      env: { ...io.env, CI: '1', NO_COLOR: '1' },
      timeoutMs: CHANGE_MS,
      captureStdout: true,
    })
    const after = await this.read(pending.id)
    if (result.exitCode === ELSEWHERE && after.percent !== from)
      return this.refused(pending, after, tries)
    if (after.percent === pending.percent) return this.applied(pending, after)
    const said = oneLine((result.stdout ?? '').trim().split('\n').at(-1) ?? '', 200)
    const ended = result.timedOut
      ? 'did not end in time'
      : result.exitCode === ELSEWHERE
        ? `was refused, because somebody moved it${said ? ` (${said})` : ''}`
        : result.exitCode === 0
          ? 'ended well'
          : `ended with code ${result.exitCode}`
    this.saw(
      pending.percent,
      result.timedOut
        ? { result: 'not known', reason: 'its command did not end in time' }
        : after.percent === null
          ? { result: 'not known', reason: 'the flag could not be read' }
          : { result: 'different', found: `it is at ${after.percent}%` },
    )
    const reason = `The change of ${this.state.flag} to ${pending.percent}% ${ended}, and the flag says ${after.percent === null ? 'nothing' : `${after.percent}%`}.`
    this.save({
      ...this.state,
      pending: { ...pending, failed: { at: iso(this.now), reason } },
      held: {
        at: iso(this.now),
        reason,
        next: `Correct it, and then run wl factory start or wl rollout ${this.context.run.slug} --applied.`,
      },
    })
    return null
  }

  private saw(percent: number, seen: Pick<ActionSeen, 'result' | 'found' | 'reason'>) {
    const { root, store, run } = this.context
    record({ root, store, run: run.id }, flagSeen(percent, seen))
  }

  /** Somebody moved the flag after the last reading, and the command left it there. */
  private async refused(
    pending: PendingRollout,
    after: RolloutState['exposure'],
    tries: number,
  ): Promise<string | null> {
    if (pending.decision === 'rollback') {
      if (after.percent === pending.percent) return this.applied(pending, after)
      // Harm does not wait for the next reading when somebody moved it to another place above.
      if (above(after, pending) && tries > 1) return this.apply(pending, after.percent, tries - 1)
      return this.hold(this.moved(after) ?? '')
    }
    this.saw(pending.percent, {
      result: 'different',
      found: `somebody moved it${after.percent === null ? '' : ` to ${after.percent}%`}`,
    })
    const { held: _held, ...known } = this.state
    const free = { ...known, exposure: after, pending: null }
    const { next } = stepNumbers(this.rollout, after.percent)
    return this.save({ ...free, due: rolloutDue(free, next) })
      ? this.hold(this.moved(after) ?? '')
      : null
  }

  /** Why the flag cannot be moved from here, when it is not where the last recorded step left it. */
  private moved({ percent, detail }: RolloutState['exposure']): string | null {
    const { flag } = this.state
    if (percent === null) return `${flag} could not be read${detail ? `: ${detail}` : ''}.`
    const recorded = recordedPercent(this.state)
    return percent === recorded
      ? null
      : `${flag} is at ${percent}%, and the last recorded step left it at ${recorded}%. Somebody moved it, so it stays there.`
  }

  private applied(pending: PendingRollout, exposure: RolloutState['exposure']): string | null {
    const { id, step, decision, note, messages, policy, numbers } = pending
    const steps = [
      ...this.state.steps,
      {
        ...{ id, step, decision, note, messages, exposure, at: iso(this.now) },
        ...(policy ? { policy } : {}),
        ...(numbers ? { numbers } : {}),
      },
    ]
    const { held: _held, ...known } = this.state
    const next = { ...known, exposure, pending: null, step, steps, criteria: [] }
    const { next: upcoming } = stepNumbers(this.rollout, exposure.percent)
    if (!this.save({ ...next, due: rolloutDue(next, upcoming) })) return null
    this.saw(pending.percent, { result: 'seen' })
    return `${this.state.flag} is at ${exposure.percent}%, by the policy.`
  }

  private get rollout() {
    return this.plan.rollout as NonNullable<ReturnType<typeof releasePlan>['rollout']>
  }

  private async move(
    decision: 'widen' | 'rollback',
    percent: number,
    step: number | null,
    seen: RolloutState,
    note: string,
  ): Promise<string | null> {
    const { root, store } = this.place
    // Reading the numbers can take minutes, and somebody can have turned the flag off meanwhile.
    const id = newRunId('rollout')
    const found = await this.read(id)
    const moved = this.moved(found)
    // The person can also take the grant away in that time, and then nothing is written down either.
    const refused = lastLook(this.place, this.grant, decision === 'rollback' ? 'flag back' : 'flag')
    if (refused) {
      this.place.notes.push(`${this.state.flag} was not taken to ${percent}%. ${refused}.`)
      return null
    }
    const bindings = resolveBindings(root, store)
    if (moved && decision === 'widen') return this.hold(moved)
    const from = above(found, { percent }) ? found.percent : recordedPercent(seen)
    const pending: PendingRollout = {
      ...{ id, step, decision, note, percent, evidence: 'prepared' },
      change: flagChange(this.state.flag, percent, this.binding, from),
      messages: decision === 'widen' ? messagesFor(this.context, this.plan, bindings, percent) : [],
      ...{ policy: this.grant.id, numbers: seen.criteria },
    }
    const { held: _held, ...known } = seen
    const evidence = `${this.state.flag} from ${from}% to ${percent}%. ${note}`
    const intent = {
      ...known,
      ...{ due: 'apply' as const, pending },
      decision: { decision, note, policy: this.grant.id },
    }
    if (!this.save(intent, evidence)) return null
    // Harm stops the factory also when the flag cannot go back from here. It goes back from any place
    // above, because turning something off has to work wherever somebody left it.
    return moved && !above(found, pending) ? this.hold(moved) : this.apply(pending, from)
  }

  /** The last percentage under this one that was applied, which is what worked before. */
  private lastGood(percent: number): number {
    const earlier = this.state.steps
      .slice(0, -1)
      .reverse()
      .find(({ exposure }) => exposure.percent !== null && exposure.percent < percent)
    return earlier?.exposure.percent ?? 0
  }

  private deployment(): 'ready' | 'waits' | 'failed' {
    const { root, io } = this.place
    const { merge, pr } = this.context.run
    if (!merge || !pr) return 'ready'
    const { state } = hostFor(root, io.env, pr.url).commitChecks(
      merge.commit,
      pr.url,
      Date.now() + ANSWER_MS,
    )
    // The person recorded a release that has no deployment to look at, so they know that it is out.
    if (state === 'completed' || state === 'absent') return 'ready'
    return state === 'failed' ? 'failed' : 'waits'
  }

  async go(): Promise<string | null> {
    const { root, store, io } = this.place
    const { run } = this.context
    const { flag, pending } = this.state
    const last = this.state.steps.at(-1)
    if (pending && !pending.policy)
      return this.hold(
        `A change of ${flag} to ${pending.percent}% that a person decided waits to be applied.`,
        `wl rollout ${run.slug} --applied`,
      )
    const exposure = await this.read(`policy:${last?.id ?? 'start'}`)
    const { percent } = exposure
    if (pending && percent === pending.percent) return this.applied(pending, exposure)
    if (pending?.decision === 'rollback' && above(exposure, pending))
      return this.apply(pending, exposure.percent)
    const moved = this.moved(exposure)
    if (moved || percent === null) return this.hold(moved ?? '')
    if (pending) {
      if (pending.decision === 'widen' && pending.percent > this.given.limit)
        return this.hold(
          `The change of ${flag} to ${pending.percent}% was prepared, and the policy may give up to ${this.given.limit}%.`,
        )
      // Going back is tried at every reading. Going on that failed waits for the person.
      const again = (readIntake(store, root).after ?? '') > (pending.failed?.at ?? '')
      if (pending.decision === 'rollback') return this.apply(pending, percent)
      if (pending.failed && !again) {
        if (lastSeen(run, 'flag')?.result === 'not known')
          this.saw(pending.percent, { result: 'different', found: `it is at ${percent}%` })
        return null
      }
      // Its numbers can be from days ago, so the step is decided again.
      const { held: _held, ...known } = this.state
      const free = { ...known, exposure, pending: null }
      if (!this.save({ ...free, due: rolloutDue(free, stepNumbers(this.rollout, percent).next) }))
        return null
    }
    // After going back, only a decision of the person moves it again.
    if (wentBack(this.state)) return null

    const { step, next } = stepNumbers(this.rollout, percent)
    const measurements = readPrdFields(this.plan.spec.sections).metrics
    const metrics = await readMetrics(this.context, {
      ...{ when: 'current', cwd: root, io },
      period: `rollout:policy:${last?.id ?? 'start'}`,
      personPeriod: rolloutPersonPeriod(run),
    })
    const criteria = criteriaFor(
      this.rollout,
      ...([step, next, metrics, measurements, run.confirmations, this.state.steps] as const),
    )
    const seen: RolloutState = {
      ...this.state,
      ...{ step, exposure, criteria },
      due: rolloutDue({ ...this.state, step, exposure }, next),
    }
    const crossed = criteria.filter((item) => item.crossed)
    if (crossed.length) {
      const why = crossed.map(numberLine).join('; ')
      if (!percent) return this.hold(`${flag} does not start, because of ${why}.`)
      return this.move('rollback', this.lastGood(percent), null, seen, `It did harm: ${why}.`)
    }
    const target = next === null ? undefined : this.rollout.steps[next - 1]
    if (!target) {
      this.free()
      return null
    }
    // The person said that it stays here or went back, and a policy does not say otherwise.
    const { decision } = this.state
    if (decision && decision.decision !== 'widen' && !decision.policy) return null
    // Without its numbers nobody would see harm, so that is not left for the end of the step.
    const failed = metrics.find(({ state }) => state === 'failed')
    if (failed)
      return this.hold(
        `${flag} stays at ${percent}%, because ${failed.metric} could not be read: ${(failed.detail ?? '').split('\n')[0]}`,
      )
    // A number whose window started before the step is still about the exposure before it.
    const windows = measurements
      .filter(
        ({ metric, kind }) =>
          kind === 'guardrail' || criteria.some(({ text }) => text.includes(metric)),
      )
      .map(({ window }) => windowHours(window) ?? 0)
    const wait = Math.max(this.grant.expose?.wait ?? 0, ...windows)
    if (last && this.now - Date.parse(last.at) < wait * HOUR) {
      this.free()
      return null
    }
    const stops = preventsWidening(criteria)
    // The entry that repeats the exit of the step before says nothing that the exit does not.
    const unread =
      stops.find(({ met, text }) => met === null && !(derivedExit(text) && stops.length > 1)) ??
      criteria.find(declared)
    if (unread)
      return this.hold(
        unread.confirm || unread.reading || declared(unread)
          ? `${flag} stays at ${percent}%, because the next step needs a person: ${unread.text}.`
          : `${flag} stays at ${percent}%, because there is no number for ${unread.text}.`,
      )
    const unnamed = measurements.map(baselineProblem).find(Boolean)
    if (unnamed && metrics.some(({ baseline }) => baseline?.value == null))
      return this.hold(`${flag} stays at ${percent}%. ${unnamed}`)
    const deployment = this.deployment()
    if (deployment === 'failed')
      return this.hold(`${flag} stays at ${percent}%, because its deployment failed.`)
    if (stops.length || deployment === 'waits') {
      this.free()
      return null
    }
    if (target.exposure > this.given.limit)
      return this.hold(
        `${flag} is at ${percent}%. The next step is ${target.exposure}%, and the policy may give up to ${this.given.limit}%.`,
      )
    const wrong = holdsBack(run, ['merge', 'release'], countsFrom(store, root))
    if (wrong) {
      // The person has a message about it already, and a hold would send another.
      this.place.notes.push(`${flag} stays at ${percent}%. ${seenLine(wrong)}`)
      return null
    }
    const read = criteria.filter(({ value, note }) => value || note)
    const numbers = read.map(numberLine).join('; ') || 'The plan asks for no number'
    const steps = seen.steps.map((item, index) =>
      index === seen.steps.length - 1 && item.step === step ? { ...item, exitMet: true } : item,
    )
    return this.move('widen', target.exposure, next, { ...seen, steps }, `${numbers}.`)
  }
}

/** Looks at each granted flag, at most once in `expose-interval` minutes. */
export async function followRollouts(place: Place, grant: Policy, now: number): Promise<string[]> {
  const { root, store, io, usage, notes } = place
  const { expose } = grant
  if (!expose) return []
  if (keptPoints(root, store).includes('expose')) {
    notes.push('The settings of this repository leave each step of a rollout with a person.')
    return []
  }
  const said: string[] = []
  const interval = Number(factoryPreference(root, store, 'expose-interval')) * MINUTE
  const runs = readableRuns(store, root).filter(isSound)
  for (const { id, slug, phase, rollout } of runs) {
    const given = expose.flags.find(({ flag }) => flag === rollout?.flag)
    if (!given || phase === 'learned' || phase === 'dropped') continue
    const read = readAt(store, root)
    if (now - Date.parse(read[id] ?? '1970-01-01') < interval) continue
    writeRepositoryState(store, 'rollouts', root, { ...read, [id]: iso(now) })
    try {
      const loaded = loadRun(io, slug, usage, { allowOutside: true })
      const context = { ...loaded, run: readOutcome(loaded, io) }
      const { run } = context
      const plan = releasePlan(context)
      if (!plan.rollout || plan.inherited || plan.rollout.flag !== given.flag) continue
      if (!run.merge && !run.outside && !initiativeComplete(run, runs)) continue
      const binding = resolveBindings(root, store).find(({ point }) => point === given.flag)
      if (
        binding?.channel !== 'command' ||
        binding.source !== given.read ||
        binding.change !== given.change
      ) {
        const reason = `The commands of ${given.flag} are not the ones that the policy was granted with.`
        if (run.rollout && run.rollout.held?.reason !== reason)
          appendEvent(store, run.id, root, {
            type: 'rollout.updated',
            rollout: {
              ...run.rollout,
              held: { at: iso(now), reason, next: 'Read them, and grant the policy again.' },
            },
          })
        continue
      }
      const line = await new Follow(place, grant, given, context, plan, binding, now).go()
      if (line) said.push(line)
    } catch (error) {
      notes.push(`${slug}: ${cause(error)} The next reading tries again.`)
    }
  }
  return said
}
