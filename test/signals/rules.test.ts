// What a rule accepts, how it is refused and what a field that is missing means.
import { expect, it } from 'vitest'
import { decide, parseRule, valuesSeen } from '../../src/signals/rules.js'

const signal = {
  id: 'E-412',
  title: 'Price is undefined',
  count: 38,
  people: 12,
  firstSeen: '2027-01-11T08:00:00.000Z',
  labels: ['Billing', 'third-party'],
}
const ruled = (text: string) => {
  const read = parseRule(text)
  if ('problem' in read) throw new Error(read.problem)
  return read.rule
}

it.each([
  ['people >= 5', true],
  ['people >= 12', true],
  ['people>12', false],
  ['people < 12 or count <= 38', true],
  ['count = 38', true],
  ['count != 38', false],
  ['firstSeen >= 2027-01-11', true],
  ['firstSeen = 2027-01-11', true],
  ['firstSeen < 2027-01-11', false],
  ['firstSeen > 2027-01-11T07:59:00Z', true],
  ['title has PRICE', true],
  ['title = "price is undefined"', true],
  ["title != 'price is undefined'", false],
  ['labels has billing', true],
  ['labels has bill', false],
  ['not labels has test', true],
  // and goes before or.
  ['people >= 5 or count >= 50 and labels has test', true],
  ['(people >= 5 or count >= 50) and labels has test', false],
  ['not (people >= 5 and count >= 50)', true],
  // A field that is missing leaves a comparison open, and nothing else than it.
  ['location has src', null],
  ['not location has src', null],
  ['location has src or people >= 5', true],
  ['location has src and people >= 5', null],
  ['location has src and people >= 50', false],
  ['lastSeen >= 2027-01-01 or people >= 50', null],
])('%s is %s', (text, answer) => {
  expect(decide(ruled(text), signal)).toBe(answer)
})

it('takes a signal without labels as one that has none', () => {
  expect(decide(ruled('not labels has test'), {})).toBe(true)
})

it.each([
  ['', 'it ends where a comparison was expected'],
  ['severity >= 5', 'severity is not a field. The fields are count, people'],
  ['details has token', 'details is not a field'],
  ['people >= many', 'people needs a number, not many'],
  ['people has 5', 'people is a number, so it cannot have a text'],
  ['people >=', 'people needs a comparison, as in people >= 5'],
  ['people about 5', 'after people it needs has, >='],
  ['firstSeen > yesterday', 'firstSeen needs a date such as 2027-01-31, not yesterday'],
  ['labels = billing', 'labels is a list, so it needs has'],
  ['title > a', 'title is a text, so it needs has, = or !='],
  ['title has ""', 'title needs a text to look for'],
  ['people >= 5 count >= 50', 'count was not expected there'],
  ['(people >= 5', 'a ( has no )'],
  ['people >= 5)', ') was not expected there'],
  ['title has "price', 'it cannot be read from "price'],
  [`title has ${'a'.repeat(500)}`, 'it is longer than 500 characters'],
])('refuses %j', (text, problem) => {
  expect(parseRule(text)).toEqual({ problem: expect.stringContaining(problem) })
})

it('says the values that it looked at', () => {
  expect(valuesSeen(ruled('people >= 5 or location has src or labels has x'), signal)).toBe(
    'people is 12, it does not say its location, labels are Billing, third-party',
  )
})
