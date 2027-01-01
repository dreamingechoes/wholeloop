// A pull request can leave the project. Publish recorded outcomes and counts, since a
// reader's proof text, proposed commands and process output can contain private material.
import type { QaReport } from '../contracts/qa.js'
import { recordedHistory } from '../run/history.js'
import { cell, codeLabel } from '../shared/text.js'
import type { RunState } from '../state/run-state.js'

const label = (text: string) => cell(codeLabel(text))

function proof(report: QaReport, parts: QaReport['criteria'][number]['parts']) {
  const lines: string[] = []
  for (const { part, answers } of parts) {
    const attempts = report.cases.filter((item) => item.part === part)
    const shown = attempts.find((item) => item.outcome === 'accepted')
    if (shown) {
      lines.push(`Part ${part}: confirmed failure (exit ${shown.exit})`)
      continue
    }
    const replies = answers.filter(({ status }) => status !== 'cannot tell')
    const ran = attempts.filter((item) => item.outcome === 'passed').length
    const read = replies.filter(({ method }) => method === 'read').length
    const facts = [
      ...(read ? [`${read} by inspection`] : []),
      ...(ran ? [`${ran} passed case${ran === 1 ? '' : 's'}`] : []),
    ]
    // The part number of an unanswered question is internal to the reading.
    lines.push(facts.length ? `Part ${part}: ${facts.join(', ')}` : 'No conclusive evidence')
  }
  return lines.join('; ') || 'No recorded evidence'
}

/** Keep the person's exception visible without changing the result that the readers reached. */
export function acceptanceTable(report: QaReport, accepted: boolean) {
  const priority = (status: string) => (accepted && status === 'not met' ? 0 : 1)
  const rows = [...report.criteria].sort((a, b) => priority(a.status) - priority(b.status))
  return [
    '## Acceptance answers',
    '',
    '| Criterion | Answer | Evidence |',
    '| --- | --- | --- |',
    ...rows.map(({ criterion, status, person, parts }) => {
      const open = person && status === 'cannot tell' ? 'a person has to confirm it' : status
      const answer = accepted && status === 'not met' ? 'not met, accepted by the person' : open
      return `| ${label(criterion)} | ${answer} | ${proof(report, parts)} |`
    }),
  ].join('\n')
}

/** A description made before publication cannot claim that the host has opened the request. */
export function workTable(run: RunState) {
  const rows = recordedHistory(run)
  if (!rows.length) return ''
  return [
    '## Recorded work',
    '',
    '| Phase | Result | Readers | Tokens |',
    '| --- | --- | --- | ---: |',
    ...rows.map(({ phase, round, result, readers, tokens, current }) => {
      // The body goes to the host inside this turn. Its existence is the receipt. An update on
      // the same tree must not replace the person's edits just because that turn has now ended.
      if (phase === 'Pull request' && (current || result === 'pr opened'))
        return `| ${phase} ${round} | This pull request | wl | 0 |`
      const who = readers.map(label).join(', ') || 'Unknown'
      return `| ${phase} ${round} | ${label(result)} | ${who} | ${tokens ?? 'Unknown'} |`
    }),
  ].join('\n')
}
