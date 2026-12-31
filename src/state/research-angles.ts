// What a research from several angles knows (#526). It is projected from the recorded events, so a
// research that was cut short goes on from what each reader left, and no reader can speak for another.
import type { foundFinding, researchAngle, researchTurn } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import type { RunEvent } from './events.js'

export type ResearchAngle = Value<typeof researchAngle>
type ResearchTurn = Value<typeof researchTurn>
export type FoundFinding = Value<typeof foundFinding>

/** Each one is at least two turns that the person pays for. */
export const MAX_RESEARCH_ANGLES = 6
/** A second look costs about as much as the first, and an answer rests on very little. */
const LOOKED_AGAIN = 2

type AngleEvent = Extract<RunEvent, { type: `discover.angle${string}` }>
const isAngleEvent = (event: RunEvent): event is AngleEvent =>
  event.type === 'discover.angle' || event.type.startsWith('discover.angle-')

/** The findings that another reader looks at: the ones that matter, and then the first ones. */
export const picked = ({ findings }: Pick<ResearchAngle, 'findings'>) =>
  [...findings.filter(({ matters }) => matters), ...findings.filter(({ matters }) => !matters)]
    .slice(0, LOOKED_AGAIN)
    .sort((a, b) => a.number - b.number)

/** The findings that the brief uses and nobody has checked yet. */
export const unlooked = (angle: Pick<ResearchAngle, 'findings'>) =>
  picked(angle).filter(({ result }) => !result)

function next(angle: ResearchAngle, event: AngleEvent): ResearchAngle {
  switch (event.type) {
    case 'discover.angle-reading': {
      const { refutes, client, model, at, pid, process } = event
      const mark = refutes ? { refutes } : {}
      const working = {
        ...mark,
        client,
        model,
        at,
        pid,
        ...(event.insteadOf ? { insteadOf: event.insteadOf } : {}),
        ...(process ? { process } : {}),
      }
      if (refutes) return { ...angle, working }
      const { read: _, missing: __, ...rest } = angle
      return { ...rest, findings: [], working }
    }
    case 'discover.angle-found': {
      const { finding, where, matters } = event
      const number = angle.findings.length + 1
      const found = { number, finding, where, ...(matters ? { matters } : {}) }
      return { ...angle, findings: [...angle.findings, found] }
    }
    case 'discover.angle-read':
      return { ...angle, read: true, ...(event.missing ? { missing: event.missing } : {}) }
    case 'discover.angle-looked': {
      const { result, note } = event
      return {
        ...angle,
        findings: angle.findings.map((found) => {
          if (found.number !== event.finding) return found
          const { note: _, ...rest } = found
          return { ...rest, result, ...(note ? { note } : {}) }
        }),
      }
    }
    case 'discover.angle-turn': {
      const { refutes, client, model, started, seconds, tokens, conversation, problem } = event
      const turn: ResearchTurn = {
        ...(refutes ? { refutes } : {}),
        ...{
          client,
          model,
          at: started,
          seconds,
          tokens,
          ...(event.insteadOf ? { insteadOf: event.insteadOf } : {}),
        },
        ...(conversation ? { conversation } : {}),
        ...(problem ? { problem } : {}),
      }
      const { working: _, ...rest } = angle
      const turns = [...angle.turns, turn]
      if (refutes || !problem) return { ...rest, turns }
      // Half of an answer reads like a whole one, so nothing of it stays.
      const { read: __, missing: ___, ...empty } = rest
      return { ...empty, findings: [], turns }
    }
    default:
      return angle
  }
}

/** The angles after one more event. */
export function withAngle(
  angles: readonly ResearchAngle[] | undefined,
  event: RunEvent,
): ResearchAngle[] | undefined {
  if (!isAngleEvent(event) || event.type === 'discover.angle-asked') return angles && [...angles]
  if (event.type !== 'discover.angle')
    return angles?.map((angle) => (angle.angle === event.angle ? next(angle, event) : angle))
  const { angle, source, question, file, skipped } = event
  const known = angles?.find((item) => item.angle === angle)
  // The same question keeps its answer. Another one starts again, and what it spent stays spent.
  const same = known?.source === source && known.question === question
  const proposed: ResearchAngle = {
    ...{ angle, source, question, findings: [], turns: known?.turns ?? [] },
    ...(same ? { findings: known.findings } : {}),
    ...(same && known.read ? { read: known.read } : {}),
    ...(same && known.missing ? { missing: known.missing } : {}),
    ...(file ? { file } : {}),
    ...(skipped ? { skipped } : {}),
  }
  return known
    ? (angles ?? []).map((item) => (item.angle === angle ? proposed : item))
    : [...(angles ?? []), proposed]
}

/** The angles that somebody reads, without the ones that the person skipped. */
export const asked = (angles: readonly ResearchAngle[] | undefined) =>
  (angles ?? []).filter(({ skipped }) => !skipped)

/** Null when a part of what the readers spent is unknown. */
export const readerTokens = (angles: readonly ResearchAngle[] | undefined) =>
  (angles ?? [])
    .flatMap(({ turns }) => turns)
    .reduce<number | null>(
      (sum, { tokens }) => (sum === null || tokens === null ? null : sum + tokens),
      0,
    )

/** How an angle ended, which a brief has to say in words when it is not an answer. */
type Outcome = 'findings' | 'nothing' | 'failed' | 'waiting'

/**
 * How an angle ended. One that was read and found nothing is an answer, and one whose turns failed
 * is not.
 */
export const outcomeOf = ({ read, findings, turns }: ResearchAngle): Outcome =>
  read ? (findings.length ? 'findings' : 'nothing') : turns.length ? 'failed' : 'waiting'

/** The last thing that kept a reader from answering. */
export const problemOf = ({ turns }: ResearchAngle) =>
  turns.filter(({ refutes, problem }) => !refutes && problem).at(-1)?.problem
