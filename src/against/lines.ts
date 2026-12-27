// A case as the person reads it, before they decide (#528).
import { choiceName } from '../run/choice.js'
import { leftUnsaid, type OpposingCase } from '../state/opposing-case.js'
import { DOING } from './prompt.js'

/** The labels come from the recorded evidence, so a reader cannot make a fact look stronger. */
export const labelsOf = (
  { evidence }: Pick<OpposingCase, 'evidence'>,
  numbers: readonly number[],
) => [...new Set(numbers.flatMap((number) => evidence[number - 1]?.label ?? []))].join(', ')

/** The case with the facts behind each point, and with what is missing. */
export function caseLines(own: OpposingCase): string[] {
  const { option, points, settles, dropped, evidence, problem } = own
  const unsaid = leftUnsaid(own)
  return [
    ...(points.length
      ? [
          `The case against ${DOING[option]}:`,
          ...points.map(({ point, evidence }) => `- ${point} (${labelsOf(own, evidence)})`),
        ]
      : settles
        ? [`The recorded evidence holds nothing against ${DOING[option]}.`]
        : [
            `There is no case against ${DOING[option]}: ${problem ?? 'the reader recorded nothing.'}`,
          ]),
    // wl says it even when the reader did not, because a gap is easy to pass over.
    ...(unsaid.length
      ? ['Also missing:', ...unsaid.map(({ text }) => `- ${text.replace(/^Not known: /, '')}`)]
      : []),
    ...(settles ? [`What would settle it: ${settles}`] : []),
    ...(dropped
      ? [`Left out: ${dropped === 1 ? 'a point' : `${dropped} points`} without evidence.`]
      : []),
    ...((points.length || settles) && problem ? [`It may not be complete: ${problem}`] : []),
    `Read by ${choiceName(own)}, from ${evidence.length} recorded facts.`,
  ]
}
