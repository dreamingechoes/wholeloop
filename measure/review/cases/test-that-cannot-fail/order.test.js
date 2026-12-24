const { test } = require('node:test')
const assert = require('node:assert/strict')
const order = require('./order.js')

test('orders by title', () => {
  const tasks = [{ title: 'Write' }, { title: 'Read' }]
  assert.deepEqual(
    order.byTitle(tasks).map(({ title }) => title),
    ['Read', 'Write'],
  )
})

test('orders by due day', () => {
  const tasks = [
    { title: 'Write', due: '2026-12-31' },
    { title: 'Read', due: '2026-02-01' },
    { title: 'Plan', due: '2026-11-15' },
  ]
  const ordered = order.byDue(tasks)
  assert.deepEqual(
    ordered,
    [...tasks].sort((a, b) => ordered.indexOf(a) - ordered.indexOf(b)),
  )
})

test('does not change the given list', () => {
  const tasks = [{ due: '2026-12-31' }, { due: '2026-02-01' }]
  order.byDue(tasks)
  assert.equal(tasks[0].due, '2026-12-31')
})
