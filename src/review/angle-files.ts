// The questions that a team or a person writes for a review (#522). An angle is only text: what its
// reviewer may do comes from wl, so a file can neither widen it nor approve anything.
import { posix } from 'node:path'
import {
  angleFolder,
  type Broken,
  brokenLine,
  parseWritten,
  writtenAngles,
} from '../angles/files.js'
import { didYouMean } from '../cli/suggest.js'
import { ANGLE_NAMES, type Angle, angleNamed, MAX_MINIMUM } from './angles.js'

export { brokenLine }
export const ANGLE_FOLDER = angleFolder('review')
const FIELDS = ['name', 'about', 'when', 'client', 'model', 'minimum'] as const

export interface AngleFiles {
  /** By name, with the repository before the person and the person before the built-in ones. */
  angles: Map<string, Angle>
  broken: Broken[]
}

/** An angle as its file has it, or why it cannot be used. Pure. */
export function parseAngle(text: string): Omit<Angle, 'source' | 'file'> | { problem: string } {
  const parsed = parseWritten(text, FIELDS)
  if ('problem' in parsed) return parsed
  const { written, values } = parsed
  const when = values
    .get('when')
    ?.split(',')
    .map((pattern) => pattern.trim())
    .filter(Boolean)
  if (values.has('when') && !when?.length) return { problem: 'its when names no files' }
  const minimum = Number(values.get('minimum'))
  if (values.has('minimum') && (!Number.isInteger(minimum) || minimum < 1 || minimum > MAX_MINIMUM))
    return { problem: `its minimum is not a whole number from 1 to ${MAX_MINIMUM}` }
  return {
    ...written,
    ...(when ? { when } : {}),
    ...(values.has('minimum') ? { minimum } : {}),
  }
}

/**
 * Every angle there is. A review gives the base of its change, so that a change can not soften the
 * question that is about to judge it.
 */
export function angleFiles(root: string | null, env: NodeJS.ProcessEnv, base?: string): AngleFiles {
  const written = writtenAngles('review', parseAngle, { root, env, base })
  const angles = new Map<string, Angle>(written.angles)
  for (const name of ANGLE_NAMES) {
    const own = angleNamed(name)
    if (own && !angles.has(name)) angles.set(name, own)
  }
  return { angles, broken: written.broken }
}

/** Why a name cannot be used as an angle, or nothing when it can. */
export function angleProblem({ angles, broken }: AngleFiles, name: string): string | undefined {
  // A broken file would otherwise fall back to the angle it was written to replace.
  const own = broken.find(({ names }) => names.includes(name))
  if (own) return brokenLine(own)
  if (angles.has(name)) return undefined
  const names = [...angles.keys()]
  return `There is no angle named ${name || '""'}. ${didYouMean(name, names) ?? `The angles are ${names.join(', ')}.`}`
}

/** Whether a change touches what an angle looks at. Without when, it looks at everything. */
export const touches = ({ when }: Angle, paths: readonly string[]) =>
  !when || paths.some((path) => when.some((pattern) => posix.matchesGlob(path, pattern)))

/** An angle as a file has it, ready to save and edit. */
export const angleText = ({ name, about, when, client, model, minimum, question }: Angle) =>
  [
    '---',
    `name: ${name}`,
    `about: ${about}`,
    ...(when ? [`when: ${when.join(', ')}`] : []),
    ...(client ? [`client: ${client}`] : []),
    ...(model ? [`model: ${model}`] : []),
    ...(minimum ? [`minimum: ${minimum}`] : []),
    '---',
    question,
  ].join('\n')
