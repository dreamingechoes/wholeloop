// What a plan carries from the framed problem it starts from (#244): the problem, its evidence
// and unknowns as context, and its success measure as the draft of the Success section.
import { CliError, EXIT } from '../shared/errors.js'
import type { RunState } from '../state/run-state.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { readRunFile } from '../state/store.js'
import { evidenceItems, parseProblem } from './problem.js'

export interface FramedProblem {
  slug: string
  note: string
  problem: string
  evidence: string[]
  unknowns: string
  successMeasure: string
}

const oneLine = (text: string | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

/** The problem a plan starts from, refused unless the person decided go on it. */
export function goProblem(store: string, root: string, name: string): RunState {
  const problem = soundRun(store, root, name)
  if (problem?.kind !== 'problem')
    throw noRunNamed(name, {
      what: 'framed problem or brief *',
      next: 'check the name with wl status, or plan without --from.',
      among: listRuns(store, { repo: root }).filter(
        (run) => run.kind === 'problem' || run.kind === 'question',
      ),
    })
  if (problem.phase === 'go') return problem
  const decide = `wl frame decide ${name} go --note "<why>"`
  if (problem.phase === 'framing')
    throw new CliError(
      `${name} is still being framed, with no decision yet.`,
      EXIT.refused,
      `finish the frame, ask the person to decide, then run ${decide}.`,
    )
  throw new CliError(
    problem.phase === 'dropped'
      ? `${name} was dropped: ${problem.frame?.note ?? 'no reason recorded'}.`
      : `${name} is on hold: ${problem.frame?.note ?? 'no reason recorded'}.`,
    EXIT.refused,
    problem.phase === 'dropped'
      ? 'frame it again under a new slug, or plan without --from.'
      : `ask the person whether it goes ahead now; if it does, run ${decide}.`,
  )
}

/** The frame the go decision was taken on, as the store kept it. */
export function framedProblem(store: string, problem: RunState): FramedProblem {
  const { sections } = parseProblem(readRunFile(store, problem.id, 'problem.md') ?? '')
  return {
    slug: problem.slug,
    note: problem.frame?.note ?? '',
    problem: oneLine(sections.get('Problem')),
    evidence: evidenceItems(sections.get('Evidence') ?? '').map(oneLine),
    unknowns: oneLine(sections.get('Unknowns')),
    successMeasure: oneLine(sections.get('Success measure')),
  }
}

/**
 * The lines wl plan start prints for it; `through` names the initiative a slice inherits it from,
 * and `measures` the slice of that initiative that delivers the success measure, when it says
 * (#258). Only that slice gets the measure: a sibling copying it claims what it does not deliver.
 */
export function framedLines(
  framed: FramedProblem,
  kind: 'change' | 'initiative',
  through?: string,
  slice?: { slug: string; measures: string | null },
): string[] {
  const measure =
    kind === 'initiative'
      ? `Success measure: ${framed.successMeasure} It starts the PRD's first measurement row.`
      : slice && slice.measures === null
        ? `Success measure: ${framed.successMeasure} The slice that delivers it starts its Success section from it.`
        : slice && slice.measures !== slice.slug
          ? `Success measure: delivered by ${slice.measures}. Write this slice's own Success.`
          : `Success measure: ${framed.successMeasure} Start the Success section from it, as the spec guide says.`
  return [
    `From: ${framed.slug}${through ? ` through ${through}` : ''} (decided go: ${framed.note})`,
    `Problem: ${framed.problem}`,
    'Evidence:',
    ...framed.evidence.map((item) => `- ${item}`),
    `Unknowns: ${framed.unknowns}`,
    measure,
  ]
}
