// How difficult a task is, as its spec or its slice says it (#489). Pure, so the plan, the run and
// the reports read the same level, and a spec without one always means normal.

import type { Value } from '../contracts/schema.js'
import type { slice, taskDifficulty } from '../contracts/shared.js'
import type { Spec } from './spec.js'

export type Difficulty = Value<typeof taskDifficulty>
export type Level = Difficulty['level']

/** From the least to the most difficult, which is also the order in which a build moves up. */
export const LEVELS = ['easy', 'normal', 'hard'] as const satisfies readonly Level[]

/**
 * Whether a text is one of the three levels, as it is written in the settings and in the records.
 */
export const isLevel = (value: string): value is Level =>
  (LEVELS as readonly string[]).includes(value)

/** Why a level cannot be used, or null. */
export const difficultyProblem = (value: string) =>
  isLevel(value.trim())
    ? null
    : `The difficulty must be easy, normal or hard, not ${JSON.stringify(value.trim())}.`

/** The reason is a line of the text, so the approval of the text covers it. */
const WHY = /^\s*(?:[-*]\s+)?Why (easy|normal|hard):\s*(\S.*)$/i

/** The level and its reason from a line of a spec, or null when it names no level. */
export function reasonLine(line: string): { level: Level; why: string } | null {
  const [, level = '', why = ''] = WHY.exec(line) ?? []
  const named = level.toLowerCase()
  return isLevel(named) ? { level: named, why: why.trim() } : null
}

/** What the spec itself says. A reason for another level is left out, since the level was changed. */
export function declaredDifficulty(spec: Spec): Difficulty | null {
  const level = spec.frontMatter.difficulty?.trim()
  if (level === undefined || !isLevel(level)) return null
  const why = [...spec.sections.values()]
    .flatMap((text) => text.split('\n'))
    .map(reasonLine)
    .find((reason) => reason?.level === level)?.why
  return { level, ...(why ? { why } : {}) }
}

/** The level of a task: its spec's word, or else what its initiative said about its slice. */
export function difficultyOf(
  spec: Spec,
  parent?: { initiative: string; slice: Value<typeof slice> | undefined } | null,
): Difficulty | null {
  const inherited = parent?.slice?.difficulty
  return (
    declaredDifficulty(spec) ??
    (inherited && parent ? { ...inherited, initiative: parent.initiative } : null)
  )
}

/** The level with its reason, ready to go in a sentence. */
export const difficultyText = ({ level, why, initiative }: Difficulty) =>
  `${level}${initiative ? `, as ${initiative} says` : ''}${why ? `: ${why.replace(/[.\s]*$/, '')}` : ', without a reason'}`
