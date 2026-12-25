// Three kinds of sources print different things, and one that is wrong is refused whole.
import { expect, it } from 'vitest'
import { parseSignals } from '../../src/signals/parse.js'

it('reads errors, reported issues and the failures of a job', () => {
  // The output of errors.read, as it is.
  expect(
    parseSignals(
      JSON.stringify({
        errors: [
          {
            ...{ id: 'E-1', title: 'Price is undefined', count: 3, people: 2 },
            ...{ firstSeen: '2027-01-11T08:00:00Z', location: 'src/price.js:4' },
            email: 'reader@example.com',
          },
        ],
      }),
    ),
  ).toEqual([
    {
      ...{ id: 'E-1', title: 'Price is undefined', count: 3, people: 2 },
      ...{ firstSeen: '2027-01-11T08:00:00.000Z', location: 'src/price.js:4' },
    },
  ])
  // Issues of a tracker, with their number and their body.
  expect(
    parseSignals(
      JSON.stringify([
        {
          ...{ number: 310, title: 'The export has an empty column', body: 'It is the third.' },
          ...{ url: 'https://example.com/issues/310', labels: [{ name: 'bug' }, 'bug'] },
        },
      ]),
    ),
  ).toEqual([
    {
      ...{ id: '310', title: 'The export has an empty column', details: 'It is the third.' },
      ...{ url: 'https://example.com/issues/310', labels: ['bug'] },
    },
  ])
  // One line for each failure of a job, in text that a script wrote.
  expect(
    parseSignals(
      '{"id":"import@2027-01-11","title":"Import failed","count":"2"}\n{"id":"mail","title":"Mail failed","task":12}\n',
    ),
  ).toEqual([
    { id: 'import@2027-01-11', title: 'Import failed', count: 2 },
    { id: 'mail', title: 'Mail failed', task: '12' },
  ])
  expect(parseSignals('')).toEqual([])
  expect(parseSignals('{"errors":[]}')).toEqual([])
})

const valid = { id: 'E-1', title: 'Price' }
it.each([
  ['a text', 'nothing today', /JSON list/],
  ['an entry that is no object', [valid, 3], /Signal number 2 is not an object/],
  ['no id', [{ title: 'Price' }], /Signal number 1 needs an id/],
  ['an id with a command', [{ ...valid, id: 'E-1; rm x' }], /needs an id/],
  ['an id that is an option', [{ ...valid, id: '--create' }], /needs an id/],
  ['no title', [{ id: 'E-1' }], /The signal E-1 needs a title/],
  ['a count in words', [{ ...valid, count: 'many' }], /count of the signal E-1 is not a whole/],
  ['a negative number', [{ ...valid, people: -1 }], /people of the signal E-1 is not a whole/],
  [
    'a date in words',
    [{ ...valid, lastSeen: 'today' }],
    /lastSeen of the signal E-1 is not an ISO/,
  ],
  ['a link that runs', [{ ...valid, url: 'javascript:alert(1)' }], /url of the signal E-1/],
  ['labels that are not names', [{ ...valid, labels: [{ id: 1 }] }], /labels of the signal E-1/],
  ['two with one id', [valid, { ...valid, title: 'Other' }], /E-1 appears twice/],
])('refuses all of an answer with %s', (_name, given, problem) => {
  expect(parseSignals(typeof given === 'string' ? given : JSON.stringify(given))).toMatch(problem)
})

it('keeps plain lines and no secrets', () => {
  const [read] = parseSignals(
    JSON.stringify([
      {
        id: 'E-1',
        title: '  Price\u202e is\n\u001b[31mundefined ',
        details: 'one\r\ntwo\u0007 hunter2-hunter2',
        location: '',
        count: null,
      },
    ]),
    { API_TOKEN: 'hunter2-hunter2' },
  )
  expect(read).toMatchObject({ title: 'Price is undefined' })
  expect(JSON.stringify(read)).not.toContain('hunter2')
  expect((read as { details: string }).details.split('\n')).toHaveLength(2)
  // Somebody can cause a failure whose message is empty.
  expect(parseSignals('[{"id":"E-1","title":" "}]')).toEqual([{ id: 'E-1', title: '(no title)' }])
})
