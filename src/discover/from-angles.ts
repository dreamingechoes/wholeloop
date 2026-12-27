// What a brief owes to the readers of its research (#526). The session writes it, so wl compares each
// finding with what they recorded, and says in the brief what did not hold and what nobody answered.

import type { briefResults } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { choiceName } from '../run/choice.js'
import {
  type FoundFinding,
  outcomeOf,
  problemOf,
  type ResearchAngle,
} from '../state/research-angles.js'
import type { Asked, Place } from './places.js'
import { sourceOf } from './sources.js'

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[`"'“”‘’*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const wordsOf = (text: string) => new Set(plain(text).match(/[\p{L}\p{N}.]+/gu) ?? [])

/** Whether a source names a place, and not one that only begins like it. */
function names(source: string, where: string): boolean {
  const at = plain(source).indexOf(plain(where).replace(/[.,;]+$/, ''))
  if (at < 0) return false
  const after = plain(source)[at + plain(where).replace(/[.,;]+$/, '').length] ?? ''
  return !/[\p{L}\p{N}-]/u.test(after)
}

interface Returned extends FoundFinding {
  angle: string
}

/** The recorded finding that one of the brief repeats, or nothing when no reader returned it. */
export function returned(finding: string, angles: readonly ResearchAngle[]): Returned | undefined {
  const source = sourceOf(finding)
  const words = wordsOf(finding)
  const close = ({ finding: text }: FoundFinding) =>
    [...wordsOf(text)].filter((word) => words.has(word)).length
  return angles
    .flatMap(({ angle, findings }) => findings.map((found) => ({ ...found, angle })))
    .filter(({ where }) => names(source, where))
    .sort((a, b) => b.where.length - a.where.length || close(b) - close(a))[0]
}

const ONCE = 'It was read once.'
/** What the readers said about each finding of the brief. Null when none of them comes from one. */
export function lookedResults(
  findings: readonly string[],
  angles: readonly ResearchAngle[],
): { by: string; results: Value<typeof briefResults> } | null {
  const found = findings.map((finding) => returned(finding, angles))
  if (!found.some(Boolean)) return null
  const by = [
    ...new Set(
      angles.flatMap(({ turns }) =>
        turns.filter(({ refutes, problem }) => refutes && !problem).map(choiceName),
      ),
    ),
  ]
  return {
    by: by.join(' and ') || 'its readers',
    results: {
      answer: { result: 'unchecked', note: 'Nobody else compared it with the findings.' },
      findings: findings.map((finding, index) => {
        const own = found[index]
        // What did not hold says so in the finding itself, where nobody can miss it.
        const note = own
          ? own.result === 'unsupported'
            ? undefined
            : own.result
              ? own.note
              : ONCE
          : 'The session found it.'
        return { finding, result: own?.result ?? 'unchecked', ...(note ? { note } : {}) }
      }),
    },
  }
}

/** Findings of a place that the session never asked, and that no reader returned either. */
export const strayProblems = (
  findings: readonly string[],
  angles: readonly ResearchAngle[],
  /** The place of a finding that has one, and whether the session itself asked it. */
  placeIn: (finding: string) => string | undefined,
  session: ReadonlyMap<string, Asked>,
): string[] =>
  findings.flatMap((finding) => {
    const place = placeIn(finding)
    const read = angles.some((angle) => angle.source === place && angle.read)
    return place && read && session.get(place) === 'never' && !returned(finding, angles)
      ? [
          `No reader returned this finding from ${place}, and this session never asked it. Keep the words of its Source as wl discover run printed them: ${finding}`,
        ]
      : []
  })

const DOUBT = 'Did not hold:'
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The text of one section, with its own lines changed. */
function inSection(text: string, name: string, change: (lines: string[]) => string[]): string {
  const lines = text.split('\n')
  const from = lines.findIndex((line) => line.trim().toLowerCase() === `## ${name.toLowerCase()}`)
  if (from < 0) return text
  const length = lines.slice(from + 1).findIndex((line) => /^#{1,2}\s/.test(line))
  const to = length < 0 ? lines.length : from + 1 + length
  return [
    ...lines.slice(0, from + 1),
    ...change(lines.slice(from + 1, to)),
    ...lines.slice(to),
  ].join('\n')
}

/** Says beside each finding that did not hold what its source says instead. */
export const withDoubts = (text: string, angles: readonly ResearchAngle[]): string =>
  inSection(text, 'Findings', (lines) => {
    const items: string[][] = []
    for (const line of lines) {
      if (/^\s*[-*]\s+/.test(line) || !items.length) items.push([line])
      else items.at(-1)?.push(line)
    }
    return items.flatMap((item) => {
      const whole = item.join('\n')
      const own = /^\s*[-*]\s+/.test(whole) ? returned(oneLine(whole), angles) : undefined
      if (own?.result !== 'unsupported' || whole.includes(`(${DOUBT}`)) return item
      // Before the source, because what follows it is read as the place of the finding.
      const note = oneLine(own.note ?? 'its source does not say it').replace(
        /\bsource:/gi,
        'source',
      )
      return whole.replace(/\bsource:\s*\S/i, (start) => `(${DOUBT} ${note}) ${start}`).split('\n')
    })
  })

/** Why an angle left no answer, for somebody who was not there. Nothing when it has one. */
export function silence(
  angle: ResearchAngle,
  place: Place | undefined,
  session: Asked | undefined,
): string | undefined {
  const missing = angle.missing ? ` ${angle.missing}` : ''
  switch (outcomeOf(angle)) {
    case 'findings':
      return undefined
    case 'nothing':
      return `the source was read and does not say it.${missing}`
    case 'failed':
      return session === 'answered' ? undefined : `no answer. ${problemOf(angle) ?? ''}`.trim()
    case 'waiting':
      return session === 'answered'
        ? undefined
        : place?.channel === 'person'
          ? 'nobody asked the person.'
          : 'it was not asked in this research.'
  }
}

/** Each question without an answer, with its angle and its source, so it does not go unnoticed. */
export function withUnknowns(text: string, unknowns: readonly { mark: string; line: string }[]) {
  const added = unknowns.filter(({ mark }) => !text.includes(mark)).map(({ line }) => `- ${line}`)
  if (!added.length) return text
  return inSection(text, 'Unknowns', (lines) => {
    const kept = lines.filter((line) => !/^\s*(?:[-*]\s*)?none(?: known)?\.?\s*$/i.test(line))
    while (kept.length && !kept.at(-1)?.trim()) kept.pop()
    return [...(kept.length ? kept : ['']), ...added, '']
  })
}

/** An unanswered question as a line of the brief, with a mark by which it is found again. */
export const unknownOf = ({ angle, source, question }: ResearchAngle, why: string) => {
  const mark = `(${angle}, from ${source})`
  return { mark, line: `${oneLine(question)} ${mark}: ${why}` }
}

const WITHOUT = '> Finished without '
/** What the person decided to do without, before anything that a reader could rely on. */
export function withGaps(text: string, gaps: readonly { source: string; note: string }[]): string {
  const lines = text.split('\n').filter((line) => !line.startsWith(WITHOUT))
  if (!gaps.length) return lines.join('\n')
  const title = lines.findIndex((line) => /^#\s/.test(line))
  const said = gaps.map(({ source, note }) => `${WITHOUT}${source}: ${oneLine(note)}`)
  const rest = lines.slice(title + 1)
  while (rest[0]?.trim() === '') rest.shift()
  return [...lines.slice(0, title + 1), '', ...said, '', ...rest].join('\n')
}
