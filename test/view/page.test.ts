// The page joins what strangers, models and people wrote, and it says things that nobody checks twice.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  ago,
  duration,
  type Filter,
  factoryHeading,
  type Goal,
  heading,
  heights,
  type Looking,
  type Metric,
  metricName,
  moment,
  oldNote,
  pointsOf,
  resultsHeading,
  scale,
  shown,
  tokensText,
  valueText,
} from '../../src/view/page/model.js'
import { pageWith } from '../../src/view/write.js'
import { example } from './page-data.js'

const HOSTILE = '</script><script>alert(1)</script><!--<img src=x onerror=alert(1)>$&$`'
const dataOf = (html: string) => /id="data">(.*)<\/script>\n/.exec(html)?.[1] ?? ''

describe('the file', () => {
  it('keeps every text as data, whatever it has inside', () => {
    const [first, ...rest] = example.work
    if (!first) throw new Error('Expected work.')
    const work = [{ ...first, title: HOSTILE, says: HOSTILE }, ...rest]
    const html = pageWith({ ...example, work })
    expect(dataOf(html)).not.toContain('<')
    expect(JSON.parse(dataOf(html)).work[0].title).toBe(HOSTILE)
    // One for the data and one for the page, as the example without that text.
    expect(html.match(/<\/script>/g)).toHaveLength(2)
  })

  it('allows its own style and script by their hash, and no address', () => {
    const html = pageWith(example)
    const policy = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1]
    const hash = (tag: string) => {
      const text = new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(html)?.[1] ?? ''
      expect(text.length).toBeGreaterThan(1000)
      return `'sha256-${createHash('sha256').update(text).digest('base64')}'`
    }
    expect(policy).toBe(
      `default-src 'none'; style-src ${hash('style')}; script-src ${hash('script')}; img-src data:; base-uri 'none'; form-action 'none'`,
    )
    const own = html.replace(dataOf(html), '').replaceAll('http://www.w3.org/2000/svg', '')
    expect(own.match(/(?:https?:)?\/\/[a-z]+\.[^\s"']+/g)).toBeNull()
    expect(own).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/)
    expect(html).not.toContain('__DATA__')
  })
})

describe('the list', () => {
  const looking = (over: Partial<Looking>): Looking => ({
    ...{ project: '', filter: '', search: '' },
    ...over,
  })
  it.each<[Partial<Looking>, number, string]>([
    [{}, 10, '4 things need you'],
    [{ filter: 'needs' }, 4, '4 things need you'],
    [{ filter: 'needs', project: 'docs-site' }, 0, 'Nothing needs you now'],
    [{ project: 'docs-site' }, 1, 'Nothing needs you now'],
    [{ filter: 'working' }, 1, '1 working now'],
    [{ filter: 'working', project: 'docs-site' }, 0, 'Nothing is working now'],
    [{ filter: 'review' }, 1, '1 ready for you to review'],
    [{ filter: 'review', project: 'orders-web' }, 0, 'Nothing to review now'],
    [{ search: ' LEDGER ' }, 1, '1 result'],
    [{ search: 'payments-api', filter: 'needs' }, 2, '2 results'],
  ])('shows for %j %i items under "%s"', (over, count, title) => {
    const items = shown(example.work, looking(over))
    expect(items).toHaveLength(count)
    expect(heading(items, looking(over))).toBe(title)
  })
  it('counts one thing as one', () => {
    const one = example.work.slice(0, 1)
    expect(heading(one, looking({ filter: 'needs' as Filter }))).toBe('1 thing needs you')
  })
})

describe('its words', () => {
  const now = Date.parse('2027-01-12T09:00:00Z')
  it.each([
    [0, 'less than a minute'],
    [59 * 60, '59 min'],
    [5 * 3600, '5 h'],
    [47 * 3600, '47 h'],
    [48 * 3600, '2 days'],
  ])('says %i seconds ago as "%s"', (seconds, text) => {
    expect(ago(new Date(now - seconds * 1000).toISOString(), now)).toBe(text)
  })
  it('says how old the page is after an hour, and not before', () => {
    const read = new Date(now).toISOString()
    expect(oldNote(read, now + 59 * 60_000)).toBeNull()
    expect(oldNote(read, now + 3 * 3_600_000)).toBe('This was read 3 h ago.')
  })
  it('says the day only when it is another one', () => {
    const local = (text: string) => new Date(text).toISOString()
    const read = local('2027-01-12T09:12:00')
    expect(moment(local('2027-01-12T04:07:00'), read)).toBe('04:07')
    expect(moment(local('2027-01-02T10:05:00'), read)).toBe('2 Jan 10:05')
    expect(moment(local('2026-12-27T18:30:00'), read)).toBe('27 Dec 2026')
  })
  it.each([
    [40, '40 s'],
    [600, '10 min'],
    [7200, '2 h'],
    [7740, '2 h 9 min'],
  ])('says %i seconds as "%s"', (seconds, text) => {
    expect(duration(seconds)).toBe(text)
  })
  it.each([
    [999, '999'],
    [4100, '4.1k'],
    [212_000, '212k'],
    [999_700, '1.0M'],
    [4_505_319, '4.5M'],
  ])('says %i tokens as "%s"', (tokens, text) => {
    expect(tokensText(tokens)).toBe(text)
  })
  it.each<[number | null, string | undefined, string]>([
    [78, '%', '78%'],
    [1.4999999, 's', '1.5 s'],
    [2.1, 'errors for each user', '2.1'],
    [null, '%', 'not known'],
  ])('says %s with %s as "%s"', (value, unit, text) => {
    expect(valueText(value, unit)).toBe(text)
  })
  it.each([
    ['Search errors', 'for each user', 'Search errors (for each user)'],
    ['pages-per-visit', 'pages per visit', 'Pages per visit'],
    ['load_time', 's', 'Load time'],
  ])('names %s in %s as "%s"', (metric, unit, text) => {
    expect(metricName({ metric, unit } as Metric)).toBe(text)
  })
})

describe('the results and the factory', () => {
  it('counts what helped among what is known', () => {
    expect(resultsHeading(example.results)).toBe('2 of 3 measured changes helped')
    expect(resultsHeading(example.results.slice(0, 1))).toBe('1 of 1 measured change helped')
    expect(resultsHeading(example.results.slice(3))).toBe('No change has its numbers yet')
    expect(resultsHeading([])).toBe('Nothing is measured here yet')
  })
  it.each([
    [61, 78, 75],
    [7, 0, 0],
    [-5, -2, 1],
    [0, 0, 0],
    [null, null, 4],
  ])('keeps %s, %s and the target %s inside the drawing', (before, after, value) => {
    const line = { limit: 'at least' as const, value }
    const x = scale({ before, after, line } as Metric, 360)
    for (const number of [before ?? 0, after ?? 0, value]) {
      expect(x(number)).toBeGreaterThanOrEqual(0)
      expect(x(number)).toBeLessThanOrEqual(360)
    }
  })
  it('draws what helped as the line, and the rest apart', () => {
    const [goal] = example.goals ?? []
    if (!goal) throw new Error('Expected a goal.')
    expect(pointsOf(goal)).toEqual([
      { name: 'Start', label: '412 KB', value: 412, kept: true, open: false },
      { name: 'Compress images', label: '318 KB', value: 318, kept: true, open: false },
      { name: 'Later comments', label: 'Not proposed', value: 317, kept: false, open: false },
      // Nobody read it yet, so it stands where the goal is.
      { name: 'Smaller fonts', label: 'Building now', value: 318, kept: false, open: true },
    ])
    expect(pointsOf({ ...goal, start: null })).toEqual([])
    const [first] = goal.attempts
    if (!first) throw new Error('Expected an attempt.')
    const many = Array.from({ length: 12 }, (_, index) => ({ ...first, value: 400 - index * 10 }))
    const points = pointsOf({ ...goal, attempts: many })
    expect(points.map(({ value }) => value)).toEqual([340, 330, 320, 310, 300, 290])
    expect(points[0]).toMatchObject({ name: 'After 7', label: '340 KB' })
  })
  it.each<[number[], number | null]>([
    [[412, 318], 200],
    [[0, 0], 0],
    [[-4, 6], null],
  ])('keeps the numbers %j and the target %s inside the drawing of a goal', (values, target) => {
    const points = values.map((value) => ({ name: '', label: '', value, kept: true, open: false }))
    const y = heights(points, target, 150)
    for (const value of [...values, ...(target === null ? [] : [target])]) {
      expect(y(value)).toBeGreaterThan(0)
      expect(y(value)).toBeLessThan(150)
    }
  })
  it('says what moved and what waits', () => {
    const [factory] = example.factory
    if (!factory) throw new Error('Expected a factory.')
    expect(factoryHeading([factory])).toBe('2 tasks moved in the last day, and 1 waits for you')
    expect(factoryHeading([{ ...factory, did: [] }])).toBe(
      'Nothing moved in the last day, and 1 waits for you',
    )
    expect(factoryHeading([{ ...factory, did: [], stopped: [] }])).toBe(
      'Nothing moved in the last day',
    )
    expect(factoryHeading([])).toBe('No factory works here')
  })
})
