// The order belongs to wl. No response crosses from one first reading into another.
import type { QaReading, QaReport } from '../contracts/qa.js'
import { atOnce } from '../shared/at-once.js'
import { demonstrate, replay } from './qa-case.js'
import { answersOf, divide, testsOf } from './qa-evidence.js'
import { ask, type Reading, recoverQa } from './qa-read.js'
import { joinQa, type Responses } from './qa-report.js'

function assignments(record: QaReading) {
  const all = record.parts.map((_, index) => index + 1)
  const whole = record.mode === 'whole'
  return Array.from({ length: whole ? record.readers : record.criteria.length }, (_, index) => ({
    name: (whole ? 'reader-' : 'criterion-') + (index + 1),
    ids: whole ? all : all.filter((id) => record.parts[id - 1]?.criterion === index + 1),
  }))
}

async function experiments(run: Reading, responses: Responses) {
  const { record } = run
  // The order of the requests, including replays, determines the order of the table.
  const jobs: { reader: string; part: number; command: string; reason: string }[] = []
  for (const [reader, answers] of responses)
    for (const answer of answers ?? [])
      if (answer.status === 'not met')
        jobs.push({
          reader,
          part: answer.part,
          command: answer.command ?? '',
          reason: answer.evidence,
        })

  // Local assertions own independent checkouts. A shared project wrapper may expose the
  // same service or mutable environment to every copy and has no concurrency contract.
  const limit = run.options.project?.source ? 1 : run.parallel
  await atOnce(jobs, limit, async ({ reader, part, command, reason }) => {
    await demonstrate(run, reader, part, command, reason)
  })
  const ordered: QaReading['cases'] = Object.fromEntries(
    Object.entries(record.cases).filter(([key]) => key.startsWith('repeat-')),
  )
  for (const { reader, part } of jobs) {
    for (const attempt of [1, 2]) {
      const key = `${reader}-${part}-${attempt}`
      const item = record.cases[key]
      if (item) ordered[key] = item
    }
  }
  record.cases = ordered
}

/** Resume a pinned round. A broken environment leaves its number available for the next attempt. */
export async function inspectQa(run: Reading, previous?: QaReading): Promise<QaReport> {
  const { record, input, save, parallel } = run
  const responses: Responses = new Map()
  await recoverQa(run)
  // Reproduce the exact accepted commands before a new conversation can influence the round.
  if (previous && (previous.tree !== record.tree || run.feedback)) {
    const cases = [
      ...new Map(
        Object.values(previous.cases)
          .filter((item) => item.outcome === 'accepted')
          .map((item) => [JSON.stringify([item.part, item.command]), item]),
      ).values(),
    ]
    await atOnce(
      [...cases.entries()],
      run.options.project?.source ? 1 : parallel,
      async ([index, item]) => {
        await replay(run, `repeat-${index + 1}`, item)
      },
    )
  }
  if (!record.parts.length) {
    const split = await ask(
      run,
      'split',
      'split',
      input.criteria.map((text, i) => ({ id: i + 1, text })),
      (value) => divide(input.criteria, value),
    )
    if (!split)
      return joinQa(
        record,
        responses,
        input.tests,
        'The criteria could not be divided without changing the request.',
      )
    record.parts = split
    save()
  }
  if (run.feedback) {
    const replays = Object.values(record.cases).filter((item) => item.reader.startsWith('repeat-'))
    run.feedback = JSON.stringify({ earlier: run.feedback, observed: replays })
  }
  const readers = assignments(record)
  await atOnce(readers, parallel, async ({ name, ids }) => {
    const requested = {
      criteria: input.criteria,
      parts: ids.map((part) => ({ part, ...record.parts[part - 1] })),
    }
    const answers = await ask(run, name, 'read', requested, (value) => answersOf(ids, value))
    responses.set(name, answers)
  })
  if (input.tests.length)
    await ask(run, 'tests', 'tests', { files: input.tests, criteria: input.criteria }, (value) =>
      testsOf(input.tests, value),
    )
  const ordered: Responses = new Map(readers.map(({ name }) => [name, responses.get(name) ?? null]))
  // The execution happened before the first reading. Resume here only for the independent verdict.
  for (const item of Object.values(record.cases)) {
    if (item.reader.startsWith('repeat-') && item.outcome === 'failed')
      await demonstrate(run, item.reader, item.part, item.command, item.reason)
  }
  await experiments(run, ordered)
  return joinQa(record, ordered, input.tests)
}
