// What steps usually cost, from the ones that ended (#512).
import { describe, expect, it } from 'vitest'
import {
  type Asked,
  enoughFor,
  enoughLine,
  type Item,
  outlook,
  outlookLine,
  type Sample,
  tightLine,
  usual,
} from '../../src/cost/forecast.js'

const MODEL = { client: 'opencode', model: 'example/large' }
const asked: Asked = { step: 'build', repo: '/here', level: 'normal', ...MODEL }
const build = (minutes: number, more: Partial<Sample> = {}): Sample => ({
  ...asked,
  run: 'earlier',
  seconds: minutes * 60,
  tokens: minutes * 2000,
  at: '2026-12-01T10:00:00.000Z',
  ...more,
})
const line = (samples: Sample[], ask = asked) => outlookLine(outlook(samples, ask))
const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index))

describe('the usual range', () => {
  it.each<[string, Sample[], string]>([
    [
      'no records',
      [],
      'not enough to compare yet (no builds of normal difficulty with opencode example/large, and it takes 5)',
    ],
    [
      'four',
      [2, 3, 4, 5].map((minutes) => build(minutes)),
      'not enough to compare yet (4 builds of normal difficulty with opencode example/large, and it takes 5)',
    ],
    [
      'five',
      [2, 3, 4, 5, 5.5].map((minutes) => build(minutes)),
      '2 to 6 minutes and 4k to 11k output tokens (5 builds of normal difficulty with opencode example/large)',
    ],
    [
      'five, with one that took hours',
      [2, 3, 4, 5, 300].map((minutes) => build(minutes)),
      '2 to 5 minutes and 4k to 10k output tokens (5 builds of normal difficulty with opencode example/large)',
    ],
    [
      'many',
      times(20, (index) => build(1 + index / 4)),
      '1 to 6 minutes and 2k to 11k output tokens (20 builds of normal difficulty with opencode example/large)',
    ],
    [
      'many alike',
      times(20, () => build(0.5)),
      'about 30 seconds and about 1k output tokens (20 builds of normal difficulty with opencode example/large)',
    ],
  ])('says it for %s', (_name, samples, expected) => {
    expect(line(samples)).toBe(`Usually: ${expected}`)
  })

  it('holds most of the values, and not the extreme one', () => {
    const values = [...times(30, (index) => 100 + index * 10), 90_000]
    const { from, to } = usual(values)
    const inside = values.filter((value) => value >= from && value <= to)
    expect(inside.length / values.length).toBeGreaterThan(0.75)
    expect(to).toBeLessThan(400)
  })
})

describe('what is compared', () => {
  const five = (more: Partial<Sample>) => [2, 3, 4, 5, 6].map((minutes) => build(minutes, more))

  it.each<[string, Partial<Sample>]>([
    ['step', { step: 'plan', level: undefined }],
    ['model', { model: 'example/small' }],
    ['client', { client: 'codex' }],
    ['difficulty', { level: 'hard' }],
  ])('leaves out another %s', (_name, more) => {
    expect(line(five(more))).toContain('not enough to compare yet (no builds')
  })

  it('looks at every repository when this one has too few, and says so', () => {
    const elsewhere = five({ repo: '/there' })
    expect(line([build(40), ...elsewhere])).toBe(
      'Usually: 2 to 6 minutes and 4k to 12k output tokens (6 builds of normal difficulty with opencode example/large, in all your repositories)',
    )
    const here = times(5, () => build(20))
    expect(line([...here, ...elsewhere])).toBe(
      'Usually: about 20 minutes and about 40k output tokens (5 builds of normal difficulty with opencode example/large)',
    )
  })
})

it('says what may not fit, with the limit that is nearer', () => {
  const seen = outlook(
    [2, 3, 4, 5, 6].map((minutes) => build(minutes)),
    asked,
  )
  if (!seen.forecast) throw new Error('no forecast')
  const wide = { run: 90_000, day: 90_000 }
  expect(tightLine(seen.forecast, { tokens: wide, seconds: wide })).toBeNull()
  expect(tightLine(seen.forecast, { tokens: { run: 9000, day: 12_000 }, seconds: wide })).toBe(
    'It may not fit, because the run has 9000 output tokens left. It starts anyway. See wl policy show, or grant more with wl policy grant --tokens <run,day>.',
  )
  expect(
    tightLine(seen.forecast, { tokens: { run: 9000, day: 5000 }, seconds: { run: 300, day: 900 } }),
  ).toContain(
    'because the day has 5000 output tokens left and the run has 300s left. It starts anyway. See wl policy show, or grant more with wl policy grant --tokens <run,day> --hours <run,day>.',
  )
})

describe('what a grant is enough for', () => {
  const item = (tokens: number, repo = '/here'): Item => ({
    repo,
    tokens,
    seconds: 600,
    at: '2026-12-01T10:00:00.000Z',
  })
  const grant = {
    runs: 10,
    tokens: { run: 20_000, day: 64_000 },
    seconds: { run: 3600, day: 14_400 },
  }
  const said = (items: Item[], policy = grant) => enoughLine(enoughFor(items, '/here', policy))

  it.each<[string, Item[], typeof grant, string]>([
    [
      'by its tokens',
      times(14, () => item(10_000)),
      grant,
      'Enough for about 6 items a day like the last 14.',
    ],
    [
      'by its runs',
      times(14, () => item(1000)),
      { ...grant, runs: 1 },
      'Enough for about 1 item a day like the last 14.',
    ],
    [
      'by what one run may spend',
      times(5, () => item(30_000)),
      grant,
      'Not enough for an item like the last 5.',
    ],
    [
      'from other repositories',
      times(5, () => item(30_000, '/there')),
      { ...grant, tokens: { run: 40_000, day: 64_000 } },
      'Enough for about 2 items a day like the last 5 in all your repositories.',
    ],
    [
      'with too few',
      times(4, () => item(1000)),
      grant,
      'Not enough to say how many items a day this is for: 4 ended, and it takes 5.',
    ],
  ])('says it %s', (_name, items, policy, expected) => {
    expect(said(items, policy)).toBe(expected)
  })
})
