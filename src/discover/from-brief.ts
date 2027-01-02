// What a frame or a plan carries from the brief it starts from (#256): the question and answer as
// context, the findings with their sources kept, and the unknowns as open points.
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { type BriefParts, briefParts } from './brief.js'
import { type BriefResults, resultsOf } from './results.js'

export interface BriefOrigin extends BriefParts {
  slug: string
  /** Only a brief that was checked has them, in the order of its findings. */
  results?: BriefResults
}

/** The researched question named by --from, refused unless its brief is finished. */
export function finishedBrief(store: string, root: string, name: string): RunState {
  const brief = soundRun(store, root, name)
  if (brief?.kind !== 'question')
    throw noRunNamed(name, {
      what: 'brief *',
      next: 'check the name with wl status, or start without --from.',
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'question'),
    })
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
  const check = brief.research?.check
  return {
    slug: brief.slug,
    ...briefParts(readRunFile(store, brief.id, 'brief.md') ?? ''),
    ...(check ? { results: resultsOf(check) } : {}),
  }
}

// What is supported needs no explanation here, and it would double the length of the list.
const beside = (entry: { result: string; note?: string } | undefined) =>
  entry
    ? ` [${entry.result}${entry.note && entry.result !== 'supported' ? `: ${entry.note}` : ''}]`
    : ''

/**
 * The lines wl frame start or wl plan start prints for it. A frame keeps only the findings that
 * bear on its problem, as evidence; a plan raises the unknowns that would change it.
 */
export function briefLines(
  brief: BriefOrigin,
  target: 'frame' | 'change' | 'initiative',
  through?: string,
): string[] {
  const { results } = brief
  const doubtful = results?.findings.some(({ result }) => result === 'unsupported')
  return [
    `From: ${brief.slug}${through ? ` through ${through}` : ''} (brief)`,
    `Question: ${brief.question}`,
    `Answer: ${brief.answer}${beside(results?.answer)}`,
    results ? 'Findings, each with what a check of its source said:' : 'Findings:',
    ...brief.findings.map((item, index) => `- ${item}${beside(results?.findings[index])}`),
    `Unknowns: ${brief.unknowns}`,
    target === 'frame'
      ? 'Evidence: keep the findings that bear on this problem, each with its source unchanged; the unknowns that would change the decision go in Unknowns.'
      : 'Open points: ask the person about the unknowns that would change this plan, before writing it.',
    ...(doubtful
      ? [
          'Unsupported findings: tell the person which ones they are. Do not rely on one unless they say why it holds.',
        ]
      : []),
  ]
}
