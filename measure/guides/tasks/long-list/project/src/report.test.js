const { test } = require('node:test')
const assert = require('node:assert/strict')
const { rows } = require('./report.js')

test('keeps the order of the orders', () => {
  const orders = [
    { id: 2, total: 5, customer: 'a' },
    { id: 1, total: 3, customer: 'b' },
  ]
  assert.deepEqual(rows(orders), [
    { id: 2, total: 5 },
    { id: 1, total: 3 },
  ])
})
