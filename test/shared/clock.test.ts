// Waiting and the UTC day are the two facts a watch takes from the clock.
import { expect, it } from 'vitest'
import { nextUtcDay, systemClock } from '../../src/shared/clock.js'
import { withoutSecrets } from '../../src/shared/secrets.js'

it.each([
  ['2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00.000Z'],
  ['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z'],
  ['2028-02-28T12:00:00.000Z', '2028-02-29T00:00:00.000Z'],
])('finds the UTC day after %s', (now, next) => {
  expect(new Date(nextUtcDay(Date.parse(now))).toISOString()).toBe(next)
})

it('waits until its time or an earlier wake', async () => {
  const start = systemClock.now()
  await systemClock.sleep(start + 30, () => false)
  expect(systemClock.now()).toBeGreaterThanOrEqual(start + 30)
  await systemClock.sleep(start + 60_000, () => true)
  expect(systemClock.now()).toBeLessThan(start + 10_000)
})

it.each([
  ['a named secret', 'It said s3cr3t-value.', 'It said <hidden>.'],
  ['a bearer header', 'Authorization: Bearer abc.def', 'Authorization: Bearer <hidden>'],
  [
    'a query value',
    'See https://tracker.invalid/1?token=abc&page=2',
    'See https://tracker.invalid/1?token=<hidden>&page=2',
  ],
  ['an ordinary value', 'The home is /home/someone.', 'The home is /home/someone.'],
])('hides %s', (_name, text, expected) => {
  expect(withoutSecrets(text, { DEPLOY_TOKEN: 's3cr3t-value', HOME: '/home/someone' })).toBe(
    expected,
  )
})
