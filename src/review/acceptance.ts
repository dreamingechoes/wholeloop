// Both session commands and the controller record a complete decision through the build review gate.
// The report holds private output. Only accepted cases can become numbered correction requests.
import type { RunContext } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import type { QaReport } from '../contracts/qa.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git, treeOf } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { readQa } from '../state/qa.js'
import { checkedTree } from '../state/run-state.js'
import { appendEvent } from '../state/store.js'
import { roundStop } from './gate.js'
import type { Prepared } from './open-angles.js'
import type { Reading } from './qa-read.js'
import { readAcceptance } from './qa-session.js'
import { needsQa, standingNow } from './round.js'

function failures(report: QaReport) {
  const open = report.cases.filter((item) => item.outcome === 'accepted')
  const selected = new Map<string, typeof open>()
  for (const trial of open) {
    const place = report.findings.find(
      (item) => item.parts.includes(trial.part) && item.readers.includes(trial.reader),
    )
    const name = place?.location ?? `Part ${trial.part}`
    // A replay of the same assertion is one obligation, not a second problem at an invented line.
    const duplicates = [...selected.values()].find((group) =>
      group.some((item) => item.command === trial.command && item.part === trial.part),
    )
    if (duplicates) duplicates.push(trial)
    else selected.set(name, [...(selected.get(name) ?? []), trial])
  }
  return [...selected.entries()].map(([location, trials]) => {
    const names = report.criteria.filter((criterion) =>
      criterion.parts.some((part) => trials.some((item) => item.part === part.part)),
    )
    const item = report.findings.find((item) => item.location === location)
    const readers = [...new Set(trials.map((trial) => trial.reader))]
    // A repeated command is not a reader, and it matters only when nobody else says the same.
    const people = readers.filter((reader) => !reader.startsWith('repeat-'))
    return {
      file: location,
      line: 1,
      angle: (people.length ? people : readers).join(', '),
      level: item?.severity ?? 'important',
      note: [
        ...names.map((name) => name.criterion),
        ...[...new Map(trials.map((trial) => [trial.command, trial])).values()].map(
          (trial) => `Command: ${trial.command}\nOutput (exit ${trial.exit}): ${trial.output}`,
        ),
      ].join('\n'),
    }
  })
}

/** Only an accepted failure goes into the file of corrections. A failed setup spends no round. */
export async function inspectBuild(
  context: RunContext,
  io: Io,
  prepared: Prepared,
  begin?: (record: Reading['record'], parallel: number) => Reading['budget'],
) {
  const { root, store, run, work } = context
  const qa = run.gate?.qa
  if (!qa) throw new Error('No acceptance phase for this build.')
  const last = qa.reviews.at(-1)
  const tree = treeOf(root, prepared.head)
  if (!needsQa(run, tree) || standingNow(root, run, tree) !== 'review') {
    const saved = readQa(store, root).find((item) => item.id === last?.review)?.report
    if (saved && saved.tree === tree) return saved
    throw new CliError('There is no round to start.', EXIT.refused, `wl build finish ${run.slug}`)
  }
  if (qa.used >= qa.rounds)
    throw new CliError(
      'QA needs more rounds.',
      EXIT.refused,
      `wl build start ${run.slug} --review-rounds ${qa.used + 1}`,
    )
  const feedback = last
    ? JSON.stringify({
        findings: last.findings,
        answers: last.answers,
        changes: git(root, ['diff', '--no-ext-diff', '--no-textconv', last.tree, tree]).slice(
          0,
          12000,
        ),
      })
    : undefined
  const report = await readAcceptance(root, store, io, run.slug, {
    mode: qa.mode,
    prepared,
    series: `${run.id}-${qa.used + 1}`,
    ...(last ? { prior: last.review } : {}),
    ...(feedback ? { feedback } : {}),
    ...(begin ? { begin } : {}),
  })
  if (report.state === 'unable') return report
  if (!run.lastCheck || !checkedTree(run.lastCheck, tree) || workingTree(work) !== tree)
    throw new CliError('The files changed during QA.', EXIT.refused, `wl check --for ${run.slug}`)
  const passed = report.state !== 'failed'
  const findings = failures(report)
  const repeated = report.cases.filter((item) => item.reader.startsWith('repeat-'))
  const before = readQa(store, root).find((item) => item.id === last?.review)
  // Other criteria are another question, and nothing of the last round could be repeated.
  const asksOther =
    JSON.stringify(before?.criteria) !== JSON.stringify(report.criteria.map((c) => c.criterion))
  const progress =
    !last?.findings.length ||
    asksOther ||
    repeated.some((item) => item.outcome === 'passed' || item.outcome === 'rejected')
  const round = qa.used + 1
  const stopped = roundStop(passed, round, qa.rounds, progress)
  const result = {
    qa: true as const,
    tree,
    base: report.base,
    review: report.id,
    round,
    passed,
    scores: [],
    findings,
    aside: [],
    ...(stopped ? { stopped } : {}),
  }
  appendEvent(store, run.id, root, { type: 'build.reviewed', result })
  return report
}

/** Tell the person which commands can resolve a stop. A correction still needs fresh checks. */
export function acceptanceLines(slug: string, qa: NonNullable<RunContext['run']['gate']>['qa']) {
  if (!qa) return []
  const last = qa.reviews.at(-1)
  return [
    `QA round ${qa.used} of ${qa.rounds}.`,
    ...(last?.findings ?? []).map((finding, i) => `${i + 1}. ${finding.note}`),
    ...(last && !last.passed && !qa.stopped
      ? [
          `Correct the files or explain with wl build answer ${slug} <number> "<reason>". Then run wl check --for ${slug}.`,
        ]
      : []),
    ...(qa.stopped
      ? [
          `QA stopped: ${qa.stopped}. Only the person can give more rounds, change the spec or accept with a reason.`,
          `wl build start ${slug} --review-rounds ${qa.used + 2}`,
          `wl review accept ${slug} --note "<reason>"`,
          `wl plan check ${slug}`,
        ]
      : [`wl qa run ${slug}`]),
  ]
}
