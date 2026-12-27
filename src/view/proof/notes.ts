// What a reader has to know before they believe a change (#685): all that is not the plan and not a check
// that passed. The pull request says the same in more words for whoever merges it.
import { alteredLine } from '../../build/altered.js'
import { attentionBetween, otherCommits, treeChanges } from '../../build/changes.js'
import { checksChangedLine } from '../../build/check-changes.js'
import { exactLines } from '../../build/exact.js'
import { agreedLine } from '../../plan/proposal.js'
import type { Spec } from '../../plan/spec.js'
import { decidedAlone } from '../../plan/tracker-questions.js'
import type { RunState } from '../../state/run-state.js'
import type { ProofNote } from './report.js'

const place = ({ file, line }: { file: string; line: number }) => `${file}:${line}`

/** What somebody took although a review said something about it. */
function findings(run: RunState): ProofNote[] {
  const { gate, modelReviews = [] } = run
  const last = gate?.reviews.at(-1)
  const taken =
    last && gate?.accepted && gate.accepted.tree === run.committedTree && !last.passed
      ? last.findings.map((finding) => ({
          kind: 'accepted finding' as const,
          text: `${place(finding)}: ${finding.note}`,
          why: gate.accepted?.note ?? '',
        }))
      : []
  const reviews = gate ? gate.reviews : modelReviews
  const kept = reviews.flatMap(({ findings, answers }) =>
    answers.flatMap(({ finding, reason }) => {
      const found = findings[finding - 1]
      return found
        ? [{ kind: 'finding kept' as const, text: `${place(found)}: ${found.note}`, why: reason }]
        : []
    }),
  )
  // Every later round repeats what is still open.
  return [...taken, ...kept].filter(
    ({ kind, text }, index, all) =>
      all.findIndex((other) => other.kind === kind && other.text === text) === index,
  )
}

function places(run: RunState): ProofNote[] {
  const turns = (run.headless?.turns ?? []).filter(({ client }) => client)
  const names = [...new Set(turns.map(({ environment }) => environment ?? 'local'))]
  return names.some((name) => name !== 'local')
    ? [
        {
          kind: 'place',
          text: `It was made in: ${names.join(', ')}.`,
          why: 'The commit hooks of the project did not run there, because their code can be part of the change.',
        },
      ]
    : []
}

/** The notes of a change. What the record cannot say goes to `unknown`. */
export function notesOf(
  { root, run, spec, text }: { root: string; run: RunState; spec: Spec; text: string },
  /** Null when the repository does not have the commits any more. */
  range: { from: string; to: string } | null,
  unknown: string[],
): ProofNote[] {
  const { altered = [], checksChanged = [], reserved } = run.lastCheck ?? {}
  const notes: ProofNote[] = [
    ...altered.map((item) => ({ kind: 'altered check' as const, text: alteredLine(item) })),
    ...(checksChanged.length
      ? [{ kind: 'altered check' as const, text: checksChangedLine(checksChanged) }]
      : []),
    ...exactLines(run.lastCheck ?? {}).map((text) => ({ kind: 'altered check' as const, text })),
    ...(reserved?.accepted
      ? reserved.failed.map((rule) => ({
          ...{ kind: 'accepted check' as const, text: rule, why: reserved.accepted ?? '' },
        }))
      : []),
    ...findings(run),
    ...decidedAlone(spec).map((line) => ({ kind: 'decided alone' as const, text: line })),
    ...(run.criteria ? [{ kind: 'criteria' as const, text: agreedLine(run.criteria) }] : []),
    ...(run.replanned?.findings ?? []).map(({ note, reason }) => ({
      ...{ kind: 'spec changed' as const, text: note, why: reason },
    })),
    ...(run.taskNote ? [{ kind: 'task changed' as const, text: run.taskNote }] : []),
    ...places(run),
  ]
  if (!range || run.outside) return notes
  try {
    const { files } = treeChanges(root, range.from, range.to)
    const known = new Set(altered.map(({ path }) => path))
    for (const { path, reason } of attentionBetween(root, { ...range, files }, text))
      if (!known.has(path)) notes.push({ kind: 'beyond the plan', text: `${path}: ${reason}` })
    for (const { sha, subject } of otherCommits(root, run, range.to))
      notes.push({ kind: 'other commit', text: `${sha.slice(0, 7)} ${subject}` })
  } catch {
    unknown.push('The files could not be compared with the plan.')
  }
  return notes
}
