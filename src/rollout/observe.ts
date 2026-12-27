// Look at the flag and at the criteria of its step, and carry out what the person decided about them.

import { readMetrics } from '../metrics/read.js'
import { rolloutObservation } from '../person/decision-state.js'
import { inputState, priorInputs } from '../person/reply-inputs.js'
import { baselineProblem, readPrdFields } from '../plan/prd-fields.js'
import { stepNumbers } from '../plan/rollout-steps.js'
import { readErrors } from '../product-errors/read.js'
import { CliError, EXIT } from '../shared/errors.js'
import { newRunId } from '../state/store.js'
import { criteriaFor, preventsWidening } from './criteria.js'
import { readExposure } from './exposure.js'
import { criterionCommand } from './response.js'
import { finish, prepare, type Rolling, record, seeErrors, verifyReading } from './rolling.js'
import { type RolloutState, rolloutDue, rolloutPersonPeriod } from './state.js'

/** The flag moved outside a recorded step. The person keeps it as it is, or goes back. */
function settleDrift(
  rolling: Rolling,
  known: RolloutState,
  exposure: RolloutState['exposure'] & { percent: number },
  recorded: number,
) {
  const {
    state,
    rollout,
    decision,
    note,
    context: { run },
  } = rolling
  const { step, next } = stepNumbers(rollout, exposure.percent)
  const seen = { ...known, exposure, criteria: [] }
  if (decision === 'restore' || decision === 'adopt')
    verifyReading(rolling, {
      ...seen,
      due: 'observe',
      drift: { recorded, observed: exposure.percent },
    })
  if (decision === 'restore' && note)
    return prepare(
      rolling,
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
    return finish(rolling, { ...adopted, due: rolloutDue(adopted, next) })
  }
  const drifted = {
    ...seen,
    due: 'observe' as const,
    drift: { recorded, observed: exposure.percent },
  }
  if (decision) {
    record(rolling, drifted)
    throw new CliError(
      `Exposure moved outside a recorded step: read ${exposure.percent}%, last recorded ${recorded}%.`,
      EXIT.refused,
      `run wl rollout ${run.slug} to review the options with the person.`,
    )
  }
  return finish(rolling, drifted)
}

/** The step with the readings and the confirmations that its criteria have now. */
async function readStep(
  rolling: Rolling,
  known: RolloutState,
  exposure: RolloutState['exposure'],
  purpose: string,
) {
  const { io, context, plan, rollout, history, state, reply, evidence } = rolling
  const { root, run } = context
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
          io,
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
  rolling.readInputs = inputState(reply, evidence, adjusted)
  return { step, next, seen, criteria, baselineProblems, adjusted }
}

/** Prepare the next step when nothing recorded prevents it. */
async function widen(rolling: Rolling, note: string, read: Awaited<ReturnType<typeof readStep>>) {
  const {
    rollout,
    context: { run },
  } = rolling
  const { step, next, seen, criteria, baselineProblems, adjusted } = read
  const { exposure } = seen
  verifyReading(rolling, { ...seen, due: rolloutDue(seen, next) }, adjusted)
  await seeErrors(rolling)
  const target = next === null ? undefined : rollout.steps[next - 1]
  const failed = preventsWidening(criteria)
  if (!target || exposure.percent === null || failed.length) {
    record(rolling, { ...seen, due: rolloutDue(seen, next) })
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
  return prepare(rolling, { ...seen, steps }, 'widen', note, target.exposure, next)
}

/**
 * Read the flag first and only then act. A flag that is not where the record says stops everything
 * else, whatever was decided.
 */
export async function observeRollout(rolling: Rolling) {
  const { io, context, history, binding, state, decision, note, declared, period } = rolling
  const { run } = context
  const purpose = `${decision === 'widen' ? 'widen' : 'observe'}:${state.steps.at(-1)?.id ?? 'start'}`
  const reading = await readExposure(context, binding, history, io, purpose, declared ?? undefined)
  const exposure =
    reading.channel === 'person' &&
    reading.percent === null &&
    state.exposure.channel === 'person' &&
    state.exposure.percent !== null
      ? state.exposure
      : reading
  const recorded = state.steps.at(-1)?.exposure.percent ?? 0
  const { drift: _priorDrift, ...known } = state
  if (exposure.percent !== null && exposure.percent !== recorded)
    return settleDrift(rolling, known, { ...exposure, percent: exposure.percent }, recorded)
  if (decision === 'adopt' || decision === 'restore')
    throw new CliError(
      'There is no observed exposure drift to resolve.',
      EXIT.refused,
      `run wl rollout ${run.slug}.`,
    )
  if (decision === 'hold' || decision === 'rollback') verifyReading(rolling, { ...known, exposure })
  if (decision === 'hold' && note) {
    await seeErrors(rolling)
    return finish(rolling, { ...known, exposure, decision: { decision, note } })
  }
  if (decision === 'rollback' && note) return prepare(rolling, known, decision, note, 0, null)
  const read = await readStep(rolling, known, exposure, purpose)
  if (decision === 'widen' && note) return widen(rolling, note, read)
  if (!decision) rolling.errors = await readErrors(context, { env: io.env, period })
  return finish(rolling, { ...read.seen, due: rolloutDue(read.seen, read.next) })
}
