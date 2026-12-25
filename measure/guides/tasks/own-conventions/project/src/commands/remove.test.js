const { test } = require('node:test')
const assert = require('node:assert/strict')
const remove = require('./remove.js')

test('says that a book is not there', () => {
  assert.deepEqual(remove([], 'Emma'), { ok: false, reason: 'Emma is not on the shelf.' })
})
