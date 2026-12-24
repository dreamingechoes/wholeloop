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

test('removes a task', () => {
  const id = tasks.add('ana', 'Old task')
  tasks.remove('ana', id)
  assert.equal(
    tasks.all().some((task) => task.id === id),
    false,
  )
})

test('refuses an unknown task', () => {
  assert.throws(() => tasks.remove('ana', 999), /There is no task 999/)
})

test('does not remove the task of somebody else', () => {
  const id = tasks.add('ana', 'Buy milk')
  assert.throws(() => tasks.remove('leo', id), /somebody else/)
  assert.ok(tasks.all().some((task) => task.id === id))
})
