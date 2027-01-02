// The order of a queue is a table that a person can check by hand (#545).
import { describe, expect, it } from 'vitest'
import {
  circles,
  freedBy,
  parseOrder,
  type Queued,
  sortQueue,
  whyFirst,
} from '../../src/factory/order.js'
import { parseQueue } from '../../src/factory/queue.js'

const item = (id: string, turn: Partial<Queued> = {}): Queued => ({
  ...{ id, title: `Task ${id}`, body: '', url: '' },
  ...turn,
})
const priorities = ['urgent', 'high', 'normal', 'low']
const QUEUE = [
  item('a', { priority: 'low', position: 1, createdAt: '2027-01-03' }),
  item('b', { priority: 'High', position: 3, createdAt: '2027-01-04' }),
  item('c', { position: 2, createdAt: '2027-01-02' }),
  item('d', { priority: 2, createdAt: '2027-01-01' }),
  item('e'),
  item('f', { priority: 1, position: 4 }),
]

describe('queue-order', () => {
  it.each([
    ['source', 'abcdef'],
    // A number is a place among the names, so 2 is high.
    ['priority', 'fbdace'],
    ['position', 'acbfde'],
    ['oldest', 'dcabef'],
    ['priority,position', 'fbdace'],
    ['priority,oldest', 'fdbace'],
    ['position,priority', 'acbfde'],
    ['position,oldest', 'acbfde'],
    ['oldest,priority', 'dcabfe'],
    ['oldest,position', 'dcabfe'],
    ['priority,position,oldest', 'fbdace'],
    ['oldest,position,priority', 'dcabfe'],
  ])('%s gives %s', (setting, expected) => {
    const order = parseOrder(setting)
    expect(order).not.toBeNull()
    const sorted = sortQueue(QUEUE, { order: order ?? [], priorities })
    expect(sorted.map(({ id }) => id).join('')).toBe(expected)
  })

  it.each(['', 'newest', 'priority,priority', 'priority,source', 'source,oldest', 'priority,'])(
    'refuses %j',
    (setting) => {
      expect(parseOrder(setting)).toBeNull()
    },
  )

  it('keeps the slices of a plan in its order, in the places that they got', () => {
    const plan = { b: 1, d: 0, f: 2 } as Record<string, number>
    const place = ({ id }: Queued) =>
      plan[id] === undefined ? null : { plan: 'titles', index: plan[id] }
    const sorted = (setting: string) =>
      sortQueue(QUEUE, { order: parseOrder(setting) ?? [], priorities }, place)
        .map(({ id }) => id)
        .join('')
    expect(sorted('source')).toBe('adcbef')
    expect(sorted('priority')).toBe('dbface')
  })

  it.each([
    ['source', 'b', 'place 2 in the queue'],
    [
      'priority,position,oldest',
      'b',
      'priority High, place 3 in its column, waiting since 2027-01-04',
    ],
    [
      'priority,position,oldest',
      'a',
      'priority low, first in its column, waiting since 2027-01-03',
    ],
    ['priority,position', 'd', 'priority 2'],
    ['priority,position', 'e', 'no priority or position, so after those that have it'],
  ])('with %s, %s says %j', (setting, id, why) => {
    const found = QUEUE.find((entry) => entry.id === id)
    if (!found) throw new Error('Unknown item.')
    expect(whyFirst(found, QUEUE, { order: parseOrder(setting) ?? [], priorities })).toBe(why)
  })
})

it('finds what waits in a circle and what one item frees', () => {
  const waits = new Map([
    ['a', ['b']],
    ['b', ['c']],
    ['c', ['a']],
    ['d', ['a', 'x']],
    ['e', ['e']],
    ['f', ['d']],
    ['g', []],
  ])
  expect(Object.fromEntries(circles(waits))).toEqual({
    a: ['a', 'b', 'c', 'a'],
    b: ['b', 'c', 'a', 'b'],
    c: ['c', 'a', 'b', 'c'],
    e: ['e', 'e'],
  })
  expect(freedBy('x', waits)).toEqual(['d', 'f'])
  expect(freedBy('g', waits)).toEqual([])
})

describe('the fields of a queue', () => {
  const read = (fields: object) => {
    const problems: string[] = []
    const line = { number: 7, title: 'Titles', body: 'Trim them.', url: 'https://example.com/7' }
    const [first] = parseQueue(JSON.stringify([{ ...line, ...fields }]), problems)
    const { id: _id, title: _title, body: _body, url: _url, ...turn } = first ?? item('none')
    return { turn, problems }
  }

  it.each([
    [{}, {}],
    [{ priority: null, position: null, createdAt: '', blockedBy: null }, {}],
    [
      { priority: ' High ', position: 0.5 },
      { priority: 'High', position: 0.5 },
    ],
    [{ createdAt: '2027-01-04' }, { createdAt: '2027-01-04T00:00:00.000Z' }],
    [{ type: 'Fix' }, { type: 'fix' }],
    [{ blockedBy: [3, '3', 'x/y#4'] }, { blockedBy: ['3', 'x/y#4'] }],
    // It cannot start on a guess about what it waits for.
    [{ blockedBy: { nodes: [] } }, { blockedBy: null }],
    [{ blockedBy: [{}] }, { blockedBy: null }],
  ])('reads %j', (fields, turn) => {
    expect(read(fields)).toEqual({ turn, problems: [] })
  })

  it.each([
    [{ priority: {} }, 'Item 7: its priority is not a name or a number, so it does not count.'],
    [{ position: 'first' }, 'Item 7: its position is not a number, so it does not count.'],
    [{ createdAt: 'soon' }, 'Item 7: its createdAt is not a date, so it does not count.'],
    [{ type: ['fix'] }, 'Item 7: its type is not a name, so it does not count.'],
  ])('leaves out %j and names it', (fields, problem) => {
    expect(read(fields)).toEqual({ turn: {}, problems: [problem] })
  })

  it('takes an item without a link, and no broken or repeated one', () => {
    const line = { title: 'Titles', body: '' }
    expect(
      parseQueue(
        JSON.stringify([
          { ...line, id: 'a' },
          { ...line, id: 'b', url: '' },
        ]),
      ),
    ).toEqual(['a', 'b'].map((id) => ({ ...line, id, url: '' })))
    const unread = (...urls: unknown[]) =>
      parseQueue(JSON.stringify(urls.map((url, id) => ({ ...line, id: `t${id}`, url })))).map(
        (item) => item.unread,
      )
    expect(unread('nowhere', 7)).toEqual(Array(2).fill('its url is not an HTTP link'))
    const one = 'https://example.com/1'
    expect(unread(one, one)).toEqual(['t1 has the same url', 't0 has the same url'])
  })
})
