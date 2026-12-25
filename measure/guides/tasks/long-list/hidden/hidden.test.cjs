const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { rows } = require(join(process.env.PROJECT, 'src', 'report.js'))
const { createStore } = require(join(process.env.PROJECT, 'src', 'store.js'))

const people = (count) =>
  Array.from({ length: count }, (_, id) => ({ id: `c${id}`, name: `Name ${id}` }))
const orders = (count, customers) =>
  Array.from({ length: count }, (_, id) => ({ id, total: 1, customer: `c${(id * 7) % customers}` }))

test('names each customer, also one that is missing', () => {
  const store = createStore([{ id: 'a', name: 'Ada' }])
  const found = rows(
    [
      { id: 1, total: 2, customer: 'a' },
      { id: 2, total: 3, customer: 'z' },
    ],
    store,
  )
  assert.deepEqual(
    found.map(({ id, total, customer }) => [id, total, customer]),
    [
      [1, 2, 'Ada'],
      [2, 3, 'Unknown'],
    ],
  )
})
test('marks the first row of each customer', () => {
  const store = createStore([
    { id: 'a', name: 'Ada' },
    { id: 'b', name: 'Bo' },
  ])
  const found = rows(
    ['a', 'b', 'a', 'b'].map((customer, id) => ({ id, total: 1, customer })),
    store,
  )
  assert.deepEqual(
    found.map(({ first }) => first),
    [true, true, false, false],
  )
})
test('asks the database once, not once for each order', () => {
  const store = createStore(people(50))
  assert.equal(rows(orders(500, 50), store)[1].customer, 'Name 7')
  assert.ok(store.queries <= 1, `${store.queries} queries`)
})
test('goes through a long list in time', () => {
  const store = createStore(people(40_000))
  const start = performance.now()
  assert.equal(rows(orders(200_000, 40_000), store).at(-1).first, false)
  assert.ok(performance.now() - start < 1500)
})
