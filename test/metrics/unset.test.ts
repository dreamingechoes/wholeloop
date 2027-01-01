// A reading that fails names the variable that it needed, and a change is told as the table shows it.
import { expect, it } from 'vitest'
import { unsetVariables } from '../../src/metrics/unset.js'
import { observationChange } from '../../src/person/decision-state.js'

it.each([
  ['curl "$PAGE_URL"', ['PAGE_URL']],
  ['curl "${PAGE_URL}/a" "$PAGE_URL"', ['PAGE_URL']],
  ['curl "$SET_ONE"', []],
  ['curl "$EMPTY_ONE"', ['EMPTY_ONE']],
  ['curl "${PAGE_URL:-https://shop.example}"', []],
  ['PAGE_URL=https://shop.example; curl "$PAGE_URL"', []],
  ["awk '{ print $1 }' file", []],
])('%s needs %j', (command, missing) => {
  expect(unsetVariables(command, { SET_ONE: 'yes', EMPTY_ONE: '' })).toEqual(missing)
})

it.each([
  [
    '5 · change 2.1509575883816465%',
    '4 · change -10.123456%',
    '5 · change 2.151%',
    '4 · change -10.12%',
  ],
  // Both would read the same, so here the decimals are the difference.
  ['5 · change 2.15091%', '5 · change 2.15092%', '5 · change 2.15091%', '5 · change 2.15092%'],
  ['1.23456 ms', '2.34567 ms', '1.23456 ms', '2.34567 ms'],
])('tells that %s was %s', (now, before, shown, then) => {
  const name = 'metric signups'
  expect(observationChange([{ name, value: before }], [{ name, value: now }])).toBe(
    `metric signups read ${shown} instead of ${then}`,
  )
})
