// The order belongs to wl. No response crosses from one first reading into another.
import type { QaReading, QaReport } from '../contracts/qa.js'
import { atOnce } from '../shared/at-once.js'
import { demonstrate } from './qa-case.js'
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

async function experiments(run: Reading, responses: Responses, prior?: QaReading) {
  const { record } = run
  // A repair cannot make the original experiment disappear by producing a different reading.
  if (prior && prior.tree !== record.tree) {
    for (const [index, item] of Object.values(prior.cases)
      .filter((item) => item.outcome === 'accepted')
      .entries()) {
      await demonstrate(run, `repeat-${index + 1}`, item.part, item.command, item.reason)
    }
  }
  for (const [name, answers] of responses) {
    for (const answer of answers ?? []) {
      if (answer.status === 'not met')
        await demonstrate(run, name, answer.part, answer.command ?? '', answer.evidence)
    }
  }
}

/** Resume a pinned round. A broken environment leaves its number available for the next attempt. */
export async function inspectQa(run: Reading, previous?: QaReading): Promise<QaReport> {
  const { record, input, save, parallel } = run
  const responses: Responses = new Map()
  await recoverQa(run)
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
  const readers = assignments(record)
  await atOnce(readers, Math.min(record.readers, parallel), async ({ name, ids }) => {
    const requested = {
      criteria: input.criteria,
      parts: ids.map((part) => ({ part, ...record.parts[part - 1] })),
    }
    const answers = await ask(run, name, 'read', requested, (value) => answersOf(ids, value))
    responses.set(name, answers)
  })
  if (input.tests.length)
    await ask(run, 'tests', 'tests', input.tests, (value) => testsOf(input.tests, value))
  const ordered: Responses = new Map(readers.map(({ name }) => [name, responses.get(name) ?? null]))
  await experiments(run, ordered, previous)
  return joinQa(record, ordered, input.tests)
}
