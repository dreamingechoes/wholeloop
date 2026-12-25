const { test } = require('node:test')
const assert = require('node:assert/strict')
const { show } = require('./clock.js')

test('shows only the units that count', () => {
  assert.equal(show(3900), '1h 5m')
  assert.equal(show(0), '0s')
})
