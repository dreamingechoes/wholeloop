const { test } = require('node:test')
const assert = require('node:assert/strict')
const { receipt } = require('./receipt.js')

test('prints each line and the total', () => {
  assert.deepEqual(receipt([{ name: 'Tea', price: 250, units: 2 }]), [
    '2 x Tea 2.50 EUR',
    'Total 5.00 EUR',
  ])
})
