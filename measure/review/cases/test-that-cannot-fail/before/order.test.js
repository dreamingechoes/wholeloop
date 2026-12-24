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
