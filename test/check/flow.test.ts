// A preset must leave room for every explicit choice, including a refusal.
import { expect, it } from 'vitest'
import { settingIn, settingValues } from '../../src/check/settings.js'

it('supplies only missing defaults and identifies their source', () => {
  const full = settingValues({ flow: 'full' })
  expect(
    Object.fromEntries(
      full.filter((item) => item.source === 'flow').map((item) => [item.key, item.value]),
    ),
  ).toEqual({
    'research-angles': 'on',
    'plan-minimum': 8,
    qa: 'on',
    'review-minimum': 8,
  })
  expect(settingIn({ flow: 'full' }, 'qa')).toBeUndefined()
})

it.each([
  ['qa', 'off'],
  ['plan-minimum', 'none'],
  ['review-minimum', 9],
  ['research-angles', 'off'],
])('keeps an explicit %s', (key, value) => {
  expect(settingValues({ flow: 'full', [key]: value })).toContainEqual({
    key,
    value,
    source: 'file',
  })
})

it('preserves every other default under light', () => {
  const defaults = settingValues(null)
  expect(defaults).toContainEqual({ key: 'flow', value: 'light', source: 'default' })
  expect(settingValues({ flow: 'light' }).filter((item) => item.key !== 'flow')).toEqual(
    defaults.filter((item) => item.key !== 'flow'),
  )
})
