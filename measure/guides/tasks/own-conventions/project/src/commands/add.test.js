const { test } = require('node:test')
const assert = require('node:assert/strict')
const add = require('./add.js')

const context = { now: () => 1000 }

test('puts a book on the shelf with its date', () => {
  const shelf = []
  assert.deepEqual(add(shelf, 'Emma', context), { ok: true, book: { title: 'Emma', added: 1000 } })
  assert.equal(shelf.length, 1)
})
test('refuses a book that is there', () => {
  assert.equal(add([{ title: 'Emma' }], 'Emma', context).ok, false)
})
