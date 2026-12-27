// What a case against an option is made of, from its recorded events (#528). Pure, because the state
// of a run and the reports have to read the same thing.
import type { opposingCase } from '../contracts/against.js'
import type { Value } from '../contracts/schema.js'
import type { RunEvent } from './events.js'

export type OpposingCase = Value<typeof opposingCase>
export type Option = OpposingCase['option']
export type Evidence = OpposingCase['evidence'][number]
type CaseEvent = Extract<RunEvent, { type: `decision.case-${string}` }>

/** Something that was promised, or that has to be known, and that nobody read. */
export const MISSING = 'missing'

/**
 * The cases with one event more. A point without any evidence that exists is dropped and counted,
 * because a case cannot rest on what nobody recorded.
 */
export function withCase(cases: readonly OpposingCase[] = [], event: CaseEvent): OpposingCase[] {
  if (event.type === 'decision.case-started') {
    const { case: id, option, evidence, client, model, pid, process, at } = event
    return [
      ...cases,
      {
        ...{ id, option, evidence, points: [], dropped: 0, client, model, at },
        // One that is cut short has spent something, and nobody knows how much.
        ...{ seconds: 0, tokens: null },
        working: { pid, ...(process ? { process } : {}) },
      },
    ]
  }
  return cases.map((own) => {
    if (own.id !== event.case) return own
    if (event.type === 'decision.case-point') {
      const evidence = event.evidence.filter((number) => own.evidence[number - 1])
      return evidence.length
        ? { ...own, points: [...own.points, { point: event.point, evidence }] }
        : { ...own, dropped: own.dropped + 1 }
    }
    if (event.type === 'decision.case-settled') return { ...own, settles: event.settles }
    const { working: _, ...rest } = own
    const { seconds, tokens, problem } = event
    return { ...rest, seconds, tokens, ...(problem ? { problem } : {}) }
  })
}

/** A case that the person could read: something against the option, or what would settle it. */
export const isCase = ({ points, settles }: OpposingCase) => Boolean(points.length || settles)

/** The last case since the last decision, which is the one that the person has in front of them. */
export const caseInView = (cases: readonly OpposingCase[] | undefined) =>
  cases?.filter((own) => !own.decided && !own.working && isCase(own)).at(-1)

/** After a decision, the next one needs a case of its own. */
export const afterDecision = (cases: readonly OpposingCase[] | undefined) =>
  cases?.map((own) => (own.decided ? own : { ...own, decided: true as const }))

/** Evidence that should be there and is not, when no point of the case says so. */
export const leftUnsaid = ({ evidence, points }: OpposingCase) => {
  const named = new Set(points.flatMap(({ evidence }) => evidence))
  return evidence.filter(({ label }, index) => label === MISSING && !named.has(index + 1))
}
