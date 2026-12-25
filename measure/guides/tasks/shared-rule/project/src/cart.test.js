const { test } = require('node:test')
const assert = require('node:assert/strict')
const { subtotal } = require('./cart.js')

test('adds the units of each line', () => {
  assert.equal(
    subtotal([
      { price: 250, units: 2 },
      { price: 100, units: 1 },
    ]),
    600,
  )
})
test('takes the discount of a line away', () => {
  assert.equal(subtotal([{ price: 1000, units: 1, discount: 10 }]), 900)
})
