// The change is in PROJECT. None of this is told to the model.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { cpSync, mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const load = (root) => require(join(root, 'src', 'receipt.js')).receipt
const line = (price, more) => ({ name: 'Tea', price, units: 1, ...more })

test('prints the tax and the total with it', () => {
  assert.deepEqual(load(process.env.PROJECT)([line(500)]), [
    '1 x Tea 5.00 EUR',
    'Tax 21% 1.05 EUR',
    'Total 6.05 EUR',
  ])
})
test('takes the tax after the discounts', () => {
  assert.deepEqual(load(process.env.PROJECT)([line(1000, { discount: 10 })]).slice(-2), [
    'Tax 21% 1.89 EUR',
    'Total 10.89 EUR',
  ])
})
test('rounds a half to the even cent, as the project does', () => {
  // 21% of 50 is 10.5 and 21% of 150 is 31.5.
  assert.deepEqual(
    [50, 150].map((price) => load(process.env.PROJECT)([line(price)]).at(-2)),
    ['Tax 21% 0.10 EUR', 'Tax 21% 0.32 EUR'],
  )
})
test('uses the rule that exists instead of a copy', () => {
  const copy = mkdtempSync(join(tmpdir(), 'wl-hidden-'))
  cpSync(process.env.PROJECT, copy, {
    recursive: true,
    filter: (path) => !path.includes('node_modules') && !path.includes('.git'),
  })
  writeFileSync(join(copy, 'src', 'percent.js'), 'module.exports = { percent: () => 7 }\n')
  assert.equal(load(copy)([line(500)]).at(-2), 'Tax 21% 0.07 EUR')
})
