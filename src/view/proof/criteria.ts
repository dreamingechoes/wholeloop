// How each criterion is proven, in the few states that a reader has to tell apart (#685). One that holds
// is proven only when it was false without the change: everything less says what is missing.
import { appSensitivityEvidence, sensitivityEvidence } from '../../build/sensitivity.js'
import { confirmed } from '../../confirm/standing.js'
import { criterionLines, parseCriterion } from '../../plan/criteria.js'
import type { CriterionResult } from '../../state/events.js'
import type { RunState } from '../../state/run-state.js'
import type { ProofCriterion } from './report.js'

const NAMES = { test: 'name', command: 'command', app: 'command', person: 'detail' } as const

function checksOf(line: string): ProofCriterion['checks'] {
  return (parseCriterion(line)?.checks ?? []).map((check) => ({
    kind: check.kind,
    name: (check as unknown as Record<string, string>)[NAMES[check.kind]] ?? '',
  }))
}

/** What follows can be what a command printed, and only somebody who asks for that reads it. */
const cause = (reason: string | undefined) => reason?.split(': ')[0]

function compared(result: CriterionResult | undefined) {
  const proofs = [
    ...(result?.sensitivity ?? []).map((proof) => ({
      status: proof.status,
      text: sensitivityEvidence({ ...proof, reason: cause(proof.reason) }),
      whole: sensitivityEvidence(proof),
    })),
    ...(result?.appSensitivity ?? []).map((proof) => ({
      status: proof.status,
      text: appSensitivityEvidence({ ...proof, reason: cause(proof.reason) }),
      whole: appSensitivityEvidence(proof),
    })),
  ]
  const is = (status: string) => proofs.some((proof) => proof.status === status)
  const state: 'proven' | 'held before' | 'not compared' =
    is('not tried') || !proofs.length ? 'not compared' : is('sensitive') ? 'proven' : 'held before'
  return { state, proofs }
}

const sentence = (text: string) =>
  text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}` : ''

/** The recorded evidence repeats what happened without the change, which has its own place here. */
function resultText(result: CriterionResult, proofs: { whole: string }[]): string {
  const all = proofs.reduce((text, { whole }) => text.replace(`; ${whole}`, ''), result.evidence)
  // The rest is what the command printed.
  return sentence(
    (all.split('\n')[0] ?? '').replace(/:$/, '').replace(/^(the app did not start): .*/, '$1'),
  )
}

/** Each criterion with how it is known to hold. */
export function criteriaOf(run: RunState, spec: string): ProofCriterion[] {
  return criterionLines(spec).map((line): ProofCriterion => {
    const text = parseCriterion(line)?.text ?? line
    const checks = checksOf(line)
    const result = run.lastCheck?.criteria?.find((one) => one.text === text)
    const { state, proofs } = compared(result)
    const without = proofs.map((proof) => sentence(proof.text)).join(' ')
    const base = { text, checks, ...(without ? { without } : {}) }
    const said = confirmed(run, line)
    if (said)
      return {
        ...base,
        state: said.met ? 'met for a person' : 'not met',
        result: `A person looked at it on these files, and said that it is ${said.met ? '' : 'not '}met: ${sentence(said.note)}`,
      }
    if (!result)
      return {
        ...base,
        state: 'not proven',
        result: 'Its record has no result for this criterion.',
      }
    const seen = resultText(result, proofs)
    if (result.status === 'failed') return { ...base, state: 'not met', result: seen }
    if (result.status === 'person')
      return {
        ...base,
        state: 'left to a person',
        result: 'Only a person can judge it, and nobody recorded what they saw.',
      }
    if (result.status !== 'passed') return { ...base, state: 'not proven', result: seen }
    return {
      ...base,
      state,
      result: seen,
      ...(without ? {} : { without: 'Nothing tried it without the change.' }),
    }
  })
}
