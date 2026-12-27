// The table of the speed measurement is what a change is compared with, so its numbers have to be right.
import { expect, it } from 'vitest'
import { middle, table } from '../../measure/speed/run.js'

it('takes the time in the middle, whatever the slowest was', () => {
  expect(middle([5, 900, 3])).toBe(5)
  expect(middle([10, 9])).toBe(10)
  expect(middle([])).toBeNaN()
})

it('prints one line for each measurement', () => {
  expect(
    table([
      ['Node alone', 21.4],
      ['The gate', 265_300],
    ]),
  ).toBe('| What | Time |\n| --- | --- |\n| Node alone | 21 ms |\n| The gate | 265 s |')
})
