// Joining is deterministic. A minority can prove a defect and a majority cannot erase a doubt.
import type { QaAnswer, QaReading, QaReport } from '../contracts/qa.js'
import { oneLine } from '../shared/text.js'
import { reply, testsOf } from './qa-evidence.js'

export type Responses = Map<string, QaAnswer[] | null>
type Finding = QaReport['findings'][number]
const rank = { serious: 0, important: 1, minor: 2 }

function add(findings: Finding[], finding: Finding) {
  const same = findings.find((entry) => entry.location === finding.location)
  if (!same) {
    findings.push(finding)
    return
  }
  same.readers = [...new Set([...same.readers, ...finding.readers])]
  same.parts = [...new Set([...same.parts, ...finding.parts])]
  if (rank[finding.severity] < rank[same.severity]) same.severity = finding.severity
}

const unknown = 'cannot tell'
const combine = (items: { status: QaAnswer['status'] }[]): QaAnswer['status'] => {
  if (items.some((item) => item.status === 'not met')) return 'not met'
  return items.length && items.every((item) => item.status === 'met') ? 'met' : unknown
}

// Reports saved before the table distinguished uncertainty can say passed despite an open part.
function proven(criteria: QaReport['criteria']) {
  return criteria.length && criteria.every((item) => item.status === 'met') ? 'passed' : 'unproven'
}

/** A saved table still has the last word when an earlier runner used a broader meaning of passed. */
export function currentReport(report: QaReport): QaReport {
  return report.state === 'passed' ? { ...report, state: proven(report.criteria) } : report
}

/** A passing experiment removes the allegation, never supplies positive evidence for the part. */
export function joinQa(
  record: QaReading,
  responses: Responses,
  files: string[],
  problem?: string,
): QaReport {
  const { id, target, head, base, tree, mode, client, model, tasks } = record
  const cases = Object.values(record.cases)
  const findings: Finding[] = []
  const notices: string[] = []
  const missing = tasks
    .filter((task) => !task.answer)
    .map((task) => task.name)
    .sort()
  const tests = testsOf(files, reply(tasks.find((task) => task.name === 'tests')?.answer)) ?? []
  for (const test of tests)
    if (test.mistake.trim().toLowerCase() === 'none') {
      add(findings, {
        severity: 'important',
        location: test.file,
        readers: ['tests'],
        parts: [],
        reason: test.evidence,
      })
      notices.push(`${test.file}: no production mistake breaks the test. ${test.evidence}`)
    }
  if (problem) notices.push(problem)
  if (record.tasks.some((task) => task.turns.some((turn) => turn.project)))
    notices.push('A reader could not use its environment.')
  for (const name of missing) notices.push(`${name} supplied no usable answer.`)
  const parts = record.parts.map(({ criterion, text }, index) => {
    const part = index + 1
    const answers: QaReport['criteria'][number]['parts'][number]['answers'] = []
    for (const [reader, response] of responses) {
      if (mode === 'each' && reader !== `criterion-${criterion}`) continue
      const answer = response?.find((item) => item.part === part)
      const trial = cases.filter((item) => item.reader === reader && item.part === part).at(-1)
      const status = answer?.status ?? unknown
      answers.push({
        reader,
        part,
        status,
        evidence: answer?.evidence ?? 'No evidence after a retry.',
        example: answer?.example ?? 'Unknown',
        method: trial?.exit != null ? 'ran' : 'read',
        ...(answer?.location ? { location: answer.location } : {}),
      })
      if (status === unknown)
        notices.push(`Part ${part}, ${reader}: ${answer?.evidence ?? 'No evidence.'}`)
    }
    const demonstrated = cases.filter((item) => item.part === part && item.outcome === 'accepted')
    for (const item of demonstrated) {
      const source = responses.get(item.reader)?.find((answer) => answer.part === part)
      add(findings, {
        severity: source?.severity ?? 'important',
        location: source?.location?.trim() || `Part ${part}`,
        parts: [part],
        readers: [item.reader],
        reason: item.reason,
      })
    }
    for (const item of cases.filter(
      (item) => item.part === part && !['passed', 'accepted', 'invalid'].includes(item.outcome),
    )) {
      notices.push(`Part ${part}, ${item.reader}: ${item.outcome}. ${item.reason}`)
    }
    for (const answer of answers) {
      if (answer.status !== 'not met') continue
      const trial = cases
        .filter((item) => item.reader === answer.reader && item.part === part)
        .at(-1)
      if (!trial || trial.outcome === 'invalid')
        notices.push(
          `Part ${part}, ${answer.reader}: ${answer.evidence}. ${trial?.reason ?? 'No demonstration.'}`,
        )
    }
    if (!demonstrated.length && new Set(answers.map((answer) => answer.status)).size > 1)
      notices.push(`Part ${part}: the readers disagree.`)
    const status: QaAnswer['status'] = demonstrated.length
      ? 'not met'
      : answers.length && answers.every((answer) => answer.status === 'met')
        ? 'met'
        : unknown
    return { part, text, status, answers, criterion }
  })
  const criteria = record.criteria.map((criterion, index) => {
    const own = parts
      .filter((item) => item.criterion === index + 1)
      .map(({ criterion: _, ...item }) => item)
    return { criterion, status: combine(own), parts: own }
  })
  // The runner alone assigns outcomes. A broken environment cannot cancel independent proof.
  const failed = criteria.some((item) => item.status === 'not met')
  const unable =
    !failed &&
    (problem ||
      cases.some((item) => item.outcome === 'environment') ||
      ![...responses.values()].some(Boolean))
  const state = failed ? 'failed' : unable ? 'unable' : proven(criteria)
  return {
    id,
    target,
    head,
    base,
    tree,
    mode,
    client,
    model,
    state,
    round: unable ? record.round - 1 : record.round,
    criteria,
    findings: findings.sort((a, b) => rank[a.severity] - rank[b.severity]),
    notices,
    missing,
    tests,
    cases,
    turns: tasks.flatMap((task) => task.turns.map((turn) => ({ name: task.name, turn }))),
  }
}

/** Limit published notices to facts the runner can verify without copying private replies to the host. */
export function withAcceptanceNotices(generated: string, report: QaReport | undefined) {
  if (!report) return generated
  const failures = report.criteria.filter((item) => item.status === 'not met')
  // Only the approved text may leave the machine. Inline code keeps mentions, markup and
  // issue-closing instructions in a criterion from becoming host actions.
  if (failures.length) {
    const labels = failures.map(({ criterion }) => {
      const text = oneLine(criterion, criterion.length)
      const ticks = '`'.repeat(
        Math.max(0, ...[...text.matchAll(/`+/g)].map((entry) => entry[0].length)) + 1,
      )
      return `- ${ticks} ${text} ${ticks}`
    })
    generated = [generated, '', '## Demonstrated acceptance failures', '', ...labels].join('\n')
  }
  if (!report.notices.length) return generated
  // Only runner-written reasons go to the host. A reply can quote private output or host instructions.
  const reasons = new Set(
    report.cases.flatMap((item) => {
      if (item.outcome === 'rejected')
        return ['The second reader found an extra requirement in the example.']
      if (item.outcome === 'invalid') return ['A proposed demonstration could not run.']
      if (item.outcome === 'unsure')
        return ['The second reader could not establish the scope of the example.']
      return []
    }),
  )
  if (report.missing.length) reasons.add('A reader did not supply evidence after a retry.')
  if (report.tests.some((test) => test.mistake === 'none'))
    reasons.add('A changed test has no identified failure case.')
  for (const item of report.criteria.flatMap((entry) => entry.parts)) {
    if (item.status === 'cannot tell') reasons.add(`Part ${item.part} lacks conclusive evidence.`)
    if (new Set(item.answers.map((answer) => answer.status)).size > 1)
      reasons.add(`Readers disagree on part ${item.part}.`)
  }
  if (report.cases.some((item) => item.outcome === 'environment'))
    reasons.add('The project environment could not run a case.')
  if (report.state === 'unable') reasons.add('The reading environment needs attention.')
  if (!reasons.size) reasons.add('Some claims have no independent demonstration.')
  return [
    generated,
    '',
    '## Acceptance notices',
    '',
    ...[...reasons].map((reason) => `- ${reason}`),
  ].join('\n')
}
