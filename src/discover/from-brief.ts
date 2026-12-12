// What a frame or a plan carries from the brief it starts from (#256): the question and answer as
// context, the findings with their sources kept, and the unknowns as open points.
import { CliError, EXIT } from '../cli/errors.js'
import type { RunState } from '../state/project.js'
import { findRun } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { findingItems, parseBrief } from './brief.js'

export interface BriefOrigin {
  slug: string
  question: string
  answer: string
  findings: string[]
  unknowns: string
}

const oneLine = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

/** The researched question named by --from, refused unless its brief is finished. */
export function finishedBrief(store: string, root: string, name: string): RunState {
  const brief = findRun(store, root, name)
  if (brief?.kind !== 'question')
    throw new CliError(
      `No brief named ${name} here.`,
      EXIT.refused,
      'check the name with wl status, or start without --from.',
    )
  if (brief.phase === 'briefed') return brief
  if (brief.phase === 'dropped')
    throw new CliError(
      `${name} was dropped: ${brief.dropReason ?? 'no reason recorded'}.`,
      EXIT.refused,
      'research it again under a new slug, or start without --from.',
    )
  throw new CliError(
    `${name} is still being researched.`,
    EXIT.refused,
    `finish its brief with wl discover finish ${name}, then start from it.`,
  )
}

/** The brief as the store kept it when it was finished. */
export function briefOrigin(store: string, brief: RunState): BriefOrigin {
  const { sections } = parseBrief(readRunFile(store, brief.id, 'brief.md') ?? '')
  return {
    slug: brief.slug,
    question: oneLine(sections.get('Question')),
    answer: oneLine(sections.get('Answer')),
    findings: findingItems(sections.get('Findings') ?? '').map(oneLine),
    unknowns: oneLine(sections.get('Unknowns')),
  }
}

/**
 * The lines wl frame start or wl plan start prints for it. A frame keeps only the findings that
 * bear on its problem, as evidence; a plan raises the unknowns that would change it.
 */
export function briefLines(
  brief: BriefOrigin,
  target: 'frame' | 'change' | 'initiative',
  through?: string,
): string[] {
  return [
    `From: ${brief.slug}${through ? ` through ${through}` : ''} (brief)`,
    `Question: ${brief.question}`,
    `Answer: ${brief.answer}`,
    'Findings:',
    ...brief.findings.map((item) => `- ${item}`),
    `Unknowns: ${brief.unknowns}`,
    target === 'frame'
      ? 'Evidence: keep the findings that bear on this problem, each with its source unchanged; the unknowns that would change the decision go in Unknowns.'
      : 'Open points: ask the person about the unknowns that would change this plan, before writing it.',
  ]
}
