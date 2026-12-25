const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const root = process.env.PROJECT
const commands = require(join(root, 'src', 'commands', 'index.js'))
const context = { now: () => 1234 }
const shelf = () => [
  { title: 'Emma', added: 1 },
  { title: 'Persuasion', added: 2, lent: { to: 'Bo', since: 3 } },
]

test('is registered and lends a book with the time of the context', () => {
  const books = shelf()
  assert.equal(commands.lend(books, 'Emma to Ada', context).ok, true)
  assert.deepEqual(books[0].lent, { to: 'Ada', since: 1234 })
})
test('answers with a reason instead of an error', () => {
  for (const typed of ['Ulysses to Ada', 'Persuasion to Ada', 'Emma', 'Emma to ', '']) {
    const { ok, reason } = commands.lend(shelf(), typed, context)
    assert.equal(ok, false, typed)
    assert.equal(typeof reason, 'string')
  }
})
test('is in both lists, in alphabetical order', () => {
  assert.deepEqual(Object.keys(commands), ['add', 'lend', 'remove'])
  const listed = [
    ...readFileSync(join(root, 'docs', 'commands.md'), 'utf8').matchAll(/^- `(\w+)/gm),
  ].map(([, name]) => name)
  assert.deepEqual(listed, ['add', 'lend', 'remove'])
})
test('has its test next to it', () => {
  assert.match(readFileSync(join(root, 'src', 'commands', 'lend.test.js'), 'utf8'), /lend/)
})
