// The proof of an invented change, with every state of a criterion. The picture of the README is drawn
// from it: node scripts/example-page.mjs --proof <file>.
import type { Proof } from '../../src/view/proof/report.js'

const id = (letter: string) => letter.repeat(40)
const reader = 'opencode example/reader'

export const proof: Proof = {
  ...{ wl: '1.0.0', written: '2027-01-14T10:20:00.000Z', recorded: '2027-01-13T09:00:00.000Z' },
  ...{ run: 'unique-products-a1b2c3', slug: 'unique-products', kind: 'fix', checked: true },
  title: 'Count each product once in an order',
  ...{ checkedAt: '2027-01-12T09:41:00.000Z', merged: `88c01fe${'0'.repeat(33)}` },
  commit: '3f2a91c07d5be46880a1f39c2d7e64b9510cafe2',
  tree: '91bd6e02f8a74c35d0be8f126a7793cc40e51d8b',
  request: { name: 'pull request', number: 412 },
  asked:
    'An order can have the same product twice, and the report of the day counts it twice. The shop orders more than it sells.\n\nThe report should count each `product` once, with the sum of its units.',
  criteria: [
    {
      text: 'A product that is twice in an order has one line, with the sum of its units',
      state: 'proven',
      checks: [{ kind: 'test', name: 'joins a repeated product' }],
      result: 'Test "joins a repeated product" passed in test.',
      without: 'Test "joins a repeated product" fails without the change, passes with it.',
    },
    {
      text: 'An empty order has a total of 0',
      state: 'held before',
      checks: [{ kind: 'test', name: 'an empty order is 0' }],
      result: 'Test "an empty order is 0" passed in test.',
      without: 'Test "an empty order is 0" passes with and without the change.',
    },
    {
      text: 'The report of 10,000 orders takes less than a second',
      state: 'not compared',
      checks: [{ kind: 'command', name: 'npm run measure:report' }],
      result: 'Command "npm run measure:report" exited 0 in 0.6s.',
      without: 'Nothing tried it without the change.',
    },
    {
      text: 'The table can be read on a phone',
      state: 'met for a person',
      checks: [{ kind: 'person', name: 'at 375 pixels' }],
      result:
        'A person looked at it on these files, and said that it is met: the units fit next to the name.',
    },
  ],
  checks: [
    { name: 'lint', passed: true },
    { name: 'types', passed: true },
    { name: 'test', passed: true },
  ],
  reserved: [{ rule: 'Two products with the same name and another code stay apart', passed: true }],
  reservedNote: 'A model wrote them, and no person read them.',
  notes: [
    {
      kind: 'decided alone',
      text: 'Which price does a repeated product keep? The last one, because that is what the customer paid.',
    },
    {
      kind: 'finding kept',
      text: 'src/report.js:41: The list is read twice.',
      why: 'The second time is after the filter, and it has at most 50 lines.',
    },
  ],
  review: {
    ...{ passed: true, rounds: 2, reader: 'another model', builder: ['opencode example/builder'] },
    angles: [
      { angle: 'correctness', score: 9, minimum: 8, by: reader },
      { angle: 'tests', score: 10, minimum: 8, by: reader },
      { angle: 'security', score: null, minimum: 8, by: reader },
    ],
  },
  decisions: [
    {
      ...{ step: 'spec', by: 'person', at: '2027-01-12T09:14:00.000Z' },
      text: 'A person approved what to do and how to prove it.',
    },
    {
      ...{ step: 'result', by: 'policy', at: '2027-01-12T09:52:00.000Z' },
      text: 'Review by angles: 9, 10, minimum 8. No person read the change.',
      allowed:
        'fix and feat work in src and test, up to a change ready for review. Each change could use 4 attempts and 400 changed lines. Its review had to reach 8 from correctness, tests and security.',
    },
    {
      ...{ step: 'merge', by: 'not known', at: '2027-01-13T08:40:00.000Z' },
      text: 'It was merged on the code host, and the record of wl does not say by whom.',
    },
  ],
  after: { said: ['Merged on 2027-01-13 as 88c01fe.'] },
  files: [
    {
      ...{ path: 'src/report.js', status: 'modified', added: 18, removed: 6 },
      ...{ before: id('a'), after: id('b') },
    },
    {
      ...{ path: 'test/report.test.js', status: 'modified', added: 31, removed: 0 },
      ...{ before: id('c'), after: id('d') },
    },
  ],
  cost: {
    ...{ state: 'known', seconds: 1560, tokens: 36_400 },
    steps: [
      { step: 'plan', seconds: 420, tokens: 9_100 },
      { step: 'build', seconds: 780, tokens: 18_200 },
      { step: 'review', seconds: 360, tokens: 9_100 },
    ],
  },
  unknown: [],
  left: { paths: 2, names: 0, addresses: 1, secrets: 0, outputs: 3 },
}
