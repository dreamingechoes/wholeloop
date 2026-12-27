// What a decision about a released change is taken with, read in one place so that the answer, the
// record and the comparison with the last time all speak of the same numbers.
import type { loadRun } from '../build/context.js'
import { readMetrics } from '../metrics/read.js'
import { learnObservation, observationChange } from '../person/decision-state.js'
import type { heardReply } from '../person/heard.js'
import { inputState, priorInputs } from '../person/reply-inputs.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec } from '../plan/spec.js'
import type { Io } from '../shared/io.js'
import type { readRun } from '../state/store.js'
import { impactRows } from './impact.js'
import { checkSuccess, type SuccessCommandResults } from './success.js'

const TIMEOUT_MS = 10 * 60 * 1000

/**
 * Read the numbers and run the checks of the outcome, and tell what changed since the person last
 * saw them. A value that they just gave does not count as a change.
 */
export async function readEvidence(
  context: ReturnType<typeof loadRun>,
  spec: string,
  history: ReturnType<typeof readRun>,
  reply: ReturnType<typeof heardReply>,
  io: Io,
) {
  const { root, run } = context
  const metrics = await readMetrics(context, { when: 'current', cwd: root, io })
  const commandResults: SuccessCommandResults = new Map()
  const options = { cwd: root, env: io.env, timeoutMs: TIMEOUT_MS, commandResults }
  const success = await checkSuccess(spec, {
    ...options,
    metrics,
    confirmations: run.confirmations,
  })
  const measurements = readPrdFields(parseSpec(spec).sections).metrics
  const impact = impactRows(metrics, measurements)
  const observation = learnObservation(impact, success)
  const anchor = [...history].reverse().find((event) => event.type === 'learn.checked')
  const lastRead = anchor?.observation
  const prior = priorInputs(history, anchor, reply, metrics, run.confirmations)
  const adjusted = prior.adjusted
    ? learnObservation(
        impactRows(prior.metrics, measurements),
        await checkSuccess(spec, {
          ...options,
          metrics: prior.metrics,
          confirmations: prior.confirmations,
        }),
      )
    : undefined
  const changed = lastRead && observationChange(lastRead, adjusted ?? observation)
  return {
    metrics,
    success,
    impact,
    observation,
    changed,
    inputs: inputState(reply, lastRead, adjusted),
  }
}

export type Evidence = Awaited<ReturnType<typeof readEvidence>>
