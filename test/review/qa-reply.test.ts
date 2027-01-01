// A model often says what it did before its answer. What counts is the object that ends the message.
import { expect, it } from 'vitest'
import { reply } from '../../src/review/qa-evidence.js'
import { failure, ok, project, replies } from './qa-fixture.js'

const answer = { answers: [ok] }
const text = JSON.stringify(answer)
it.each([
  ['alone', text],
  ['over several lines', JSON.stringify(answer, null, 2)],
  ['in a fence', `\`\`\`json\n${text}\n\`\`\``],
  ['after a paragraph', `I read both files.\n\n${text}`],
  ['after a paragraph, in a fence', `I read both files.\n\n\`\`\`json\n${text}\n\`\`\`\n`],
  ['after another object', `The form is:\n{"answers":[]}\nMy answer:\n${text}`],
  ['after code', `The function is:\n{\n  return value\n}\n${JSON.stringify(answer, null, 2)}`],
])('reads an answer %s', (_, message) => expect(reply(message)).toEqual(answer))

it.each([
  ['nothing', undefined],
  ['only words', 'Every part is met.'],
  ['words after the object', `${text}\nI did not open the second file.`],
  ['an object inside a sentence', `I would answer ${text}`],
  ['an unfinished object', text.slice(0, -2)],
])('takes no answer from %s', (_, message) => expect(reply(message)).toBeNull())

it('keeps the first objection of a reader that explains itself before it', async () => {
  const { run } = await project('opencode', 1)
  const report = await run({
    reader: `I read the code.\n\n${JSON.stringify({ answers: [failure] })}`,
    tests: `The file has one test.\n\n${JSON.stringify(replies.tests)}`,
  })
  expect(report).toMatchObject({ state: 'failed', missing: [], criteria: [{ status: 'not met' }] })
  expect(report.turns.filter(({ name }) => name === 'tests')).toHaveLength(1)
  expect(report.turns.filter(({ name }) => name === 'reader-1')).toHaveLength(1)
})
