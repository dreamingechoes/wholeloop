const { test } = require('node:test')
const assert = require('node:assert/strict')
const dates = require('./dates.js')

test('reads a day', () => {
  assert.equal(dates.parseDate('2026-12-31').toISOString(), '2026-12-31T00:00:00.000Z')
})

test('refuses a day that does not exist', () => {
  assert.throws(() => dates.parseDate('2026-02-30'), /is not a date/)
})

test('is late after its day', () => {
  assert.equal(dates.isLate({ due: '2026-12-30' }, '2026-12-31'), true)
})

test('is not late on its day', () => {
  assert.equal(dates.isLate({ due: '2026-12-31' }, '2026-12-31'), false)
})
