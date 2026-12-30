// How the rounds of a review read in a terminal and in a pull request (#523).
import { choiceName } from '../run/choice.js'
import { cell } from '../shared/text.js'
import { widest } from './angle-lines.js'
import {
  choicesFor,
  type GateReview,
  lastSeries,
  type ReviewGate,
  type Standing,
  stopText,
} from './gate.js'

const FROM = { repository: 'the repository', user: 'you' }
const shown = (score: number | null) => (score === null ? '–' : String(score))
const place = ({ file, line }: { file: string; line: number }) => `${file}:${line}`

/** The score of each angle in every round of this series, with the last one marked when it stayed. */
function roundsTable(gate: ReviewGate): string[] {
  const series = lastSeries(gate.reviews)
  const last = series.at(-1)
  if (!last?.scores.length) return []
  const width = widest(last.scores.map(({ angle }) => angle))
  const row = (name: string, cells: string[], note = '') =>
    `  ${name.padEnd(width)}  ${cells.map((text) => text.padStart(8)).join('  ')}${note && `   ${note}`}`
  return [
    row(
      '',
      series.map(({ round }) => `round ${round}`),
    ),
    ...last.scores.map(({ angle, minimum, kept, waits }) =>
      row(
        angle,
        series.map(({ scores }) =>
          shown(scores.find((score) => score.angle === angle)?.score ?? null),
        ),
        [
          ...(minimum === gate.minimum ? [] : [`needs ${minimum}`]),
          ...(waits ? ['waited'] : kept ? ['not touched'] : []),
        ].join(', '),
      ),
    ),
  ]
}

type Aside = GateReview['aside'][number]
const noteOf = (item: Aside) =>
  `- ${place(item)}${item.angle ? ` (${item.angle})` : ''}: ${item.note}`

/** What holds nothing back, for whoever corrects the rest and can take it along (#566). */
export function asideLines(aside: readonly Aside[], only?: 'late'): string[] {
  const small = only ? [] : aside.filter(({ why }) => why === 'minor')
  const late = aside.filter((item) => item.late)
  return [
    ...(small.length ? ['Small, so they hold nothing back:', ...small.map(noteOf)] : []),
    ...(late.length
      ? [
          'Found late, in a part that had been read. They hold nothing back, and nobody checked them:',
          ...late.map(noteOf),
        ]
      : []),
  ]
}

const answered = (review: GateReview, number: number) =>
  review.answers.find(({ finding }) => finding === number)?.reason

const openLines = (review: GateReview | undefined) =>
  (review?.findings ?? []).flatMap((finding, index) => {
    const answer = review && answered(review, index + 1)
    return [
      `${index + 1}. ${finding.level}, ${finding.angle}: ${place(finding)}`,
      `   ${finding.note}`,
      ...(answer ? [`   Answered: ${answer}`] : []),
    ]
  })

/** What to do about a build with a minimum, one line for each thing that can be done. */
export function nextLines(slug: string, gate: ReviewGate, standing: Standing): string[] {
  if (standing === 'stopped') return choicesFor(slug, gate.rounds)
  if (standing === 'review') return [`wl review run ${slug}`]
  if (standing === 'correct')
    return [
      `change the code for each finding, or answer it with wl build answer ${slug} <number> "<why the code is right>"`,
      `then run wl review run ${slug}, after wl check --for ${slug} when the code changed`,
    ]
  return []
}

/** How the review of a build goes, with what is open and what to do. */
export function gateReport(slug: string, gate: ReviewGate, standing: Standing): string[] {
  const origin = gate.flow ? 'flow' : FROM[gate.from]
  const last = gate.reviews.at(-1)
  const minor = last?.aside.filter(({ why }) => why === 'minor').length ?? 0
  const refuted = last?.aside.filter(({ why }) => why === 'refuted').length ?? 0
  const aside = [
    ...(minor && standing === 'passed' ? [`${minor} minor`] : []),
    ...(refuted ? [`${refuted} refuted`] : []),
  ].join(', ')
  return [
    last
      ? `Review of ${slug}, round ${last.round} of ${Math.max(last.round, gate.rounds)} (minimum ${gate.minimum}, set by ${origin})`
      : `The review of ${slug} needs ${gate.minimum} from every angle, set by ${origin}.`,
    ...roundsTable(gate),
    ...openLines(last),
    ...asideLines(last?.aside ?? [], standing === 'passed' ? 'late' : undefined),
    ...(aside ? [`Not counted: ${aside}. wl review show ${slug} lists them.`] : []),
    ...(standing === 'passed'
      ? [
          gate.accepted && !last?.passed
            ? `The person accepted what is open: ${gate.accepted.note}`
            : 'Passed on the files that passed the checks.',
        ]
      : standing === 'stopped'
        ? [`${stopText(gate)} Nothing was committed, and the person decides:`]
        : []),
  ]
}

/** What came late stays for the person, who can weigh it when they read the change. */
export function lateMarkdown(aside: readonly Aside[], of: string): string[] {
  const late = aside.filter((item) => item.late)
  if (!late.length) return []
  return [
    '',
    `<details><summary>${late.length} ${late.length === 1 ? 'finding' : 'findings'} about ${of} that came late, for whoever reviews it</summary>`,
    '',
    'They are in a part that had already been read, so they held nothing back and no second reviewer checked them.',
    '',
    ...late.map(
      (item) => `- \`${place(item)}\`${item.angle ? ` (${item.angle})` : ''}: ${item.note}`,
    ),
    '',
    '</details>',
  ]
}

/**
 * How the review of a build ended, for a pull request, where the reader has no record to look at.
 */
export function gateMarkdown(gate: ReviewGate | undefined, tree: string | null): string[] {
  const last = gate?.reviews.at(-1)
  if (!gate || !last) return []
  const accepted = gate.accepted?.tree === tree ? gate.accepted : undefined
  // A round of now has every small finding that is left. An earlier record says it over its rounds.
  const aside = gate.reviews
    .flatMap((review) =>
      last.whole && review !== last
        ? review.aside.filter(({ why }) => why === 'refuted')
        : review.aside,
    )
    .filter(
      (item, index, all) =>
        all.findIndex(
          (other) =>
            other.note === item.note && place(other) === place(item) && other.why === item.why,
        ) === index,
    )
  const list = (title: string, lines: string[]) =>
    lines.length ? ['', `${title}:`, '', ...lines.map((line) => `- ${line}`)] : []
  const said = (item: { file: string; line: number; angle?: string; note: string }) =>
    `\`${place(item)}\`${item.angle ? ` (${item.angle})` : ''}: ${item.note}`
  const series = lastSeries(gate.reviews)
  const limit = Math.max(last.round, gate.rounds)
  const folded = (title: string, lines: string[]) =>
    lines.length ? ['', `<details><summary>${title}</summary>`, '', ...lines, '', '</details>'] : []
  const inRound = (scores: GateReview['scores'], angle: string) => {
    const own = scores.find((one) => one.angle === angle)
    return `${shown(own?.score ?? null)}${own?.waits ? ' (waited)' : ''}`
  }
  const minor = aside.filter(({ why }) => why === 'minor').map(said)
  const late = aside.filter((item) => item.late)
  const refuted = aside
    .filter(({ why }) => why === 'refuted')
    .map((item) => `${said(item)}${item.reason ? ` Refuted: ${item.reason}` : ''}`)
  const findings = (count: number) => `${count} ${count === 1 ? 'finding' : 'findings'}`
  return [
    '## Review',
    `${last.passed ? `Passed in round ${last.round}` : `Not passed after round ${last.round}`}, with a limit of ${limit} ${limit === 1 ? 'round' : 'rounds'}. The table has the score of each angle, out of 10, in every round.`,
    '',
    ...(last.scores.length
      ? [
          `| Angle | Needed | ${series.map(({ round }) => `Round ${round}`).join(' | ')} |`,
          `| --- | --- | ${series.map(() => '---').join(' | ')} |`,
          ...last.scores.map(
            ({ angle, minimum }) =>
              `| ${cell(angle)} | ${minimum} | ${series.map(({ scores }) => inRound(scores, angle)).join(' | ')} |`,
          ),
        ]
      : ['No angle was needed for this change.']),
    ...(accepted
      ? list(`Accepted by the person, because ${accepted.note}`, last.findings.map(said))
      : []),
    ...folded(
      `${findings(minor.length)} of little weight, left as they are`,
      minor.map((line) => `- ${line}`),
    ),
    ...lateMarkdown(late, 'the change'),
    ...folded(
      `${findings(refuted.length)} refuted by the second reviewer`,
      refuted.map((line) => `- ${line}`),
    ),
    ...folded(
      'Who reviewed',
      last.scores.map(
        ({ angle, score: _, minimum: __, ...choice }) => `- ${angle}: ${choiceName(choice)}`,
      ),
    ),
    '',
  ]
}
