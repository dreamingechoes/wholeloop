const { test } = require('node:test')
const assert = require('node:assert/strict')
const tasks = require('./tasks.js')

test('renames a task', () => {
  const id = tasks.add('ana', 'Buy milk')
  tasks.rename('ana', id, 'Buy bread')
  assert.equal(tasks.all().find((task) => task.id === id).title, 'Buy bread')
})

test('keeps the tasks of others', () => {
  const id = tasks.add('ana', 'Buy milk')
  assert.throws(() => tasks.rename('leo', id, 'Mine'), /somebody else/)
})
