// The questions that every research of a team or of a person has to answer (#526). A file says what
// to ask and where, and never what the answer should be.
import {
  angleFolder,
  type From,
  parseWritten,
  type Written,
  writtenAngles,
} from '../angles/files.js'
import { CliError, EXIT } from '../shared/errors.js'

export const RESEARCH_FOLDER = angleFolder('research')
const FIELDS = ['name', 'about', 'source', 'when', 'client', 'model'] as const

export interface StandingAngle extends Written {
  /** The place that it asks, by the name that wl discover start shows. */
  source: string
  /** For which questions, in words that the session judges. Without it, for all of them. */
  when?: string
}

/** An angle as its file has it, or why it cannot be used. Pure. */
export function parseStanding(text: string): StandingAngle | { problem: string } {
  const parsed = parseWritten(text, FIELDS)
  if ('problem' in parsed) return parsed
  const source = parsed.values.get('source')
  if (!source) return { problem: 'it has no source, the place that it asks' }
  const when = parsed.values.get('when')
  return { ...parsed.written, source, ...(when ? { when } : {}) }
}

export type StandingAngles = Map<string, StandingAngle & From>

/** Every one of them. A broken file stops a research, because nobody would miss its question. */
export function standingAngles(root: string, env: NodeJS.ProcessEnv): StandingAngles {
  const { angles, broken } = writtenAngles('research', parseStanding, { root, env })
  const [first] = broken
  if (first)
    throw new CliError(
      `The angle in ${first.file} cannot be used: ${first.problem}.`,
      EXIT.refused,
      'correct the file, then try again.',
    )
  return angles
}
