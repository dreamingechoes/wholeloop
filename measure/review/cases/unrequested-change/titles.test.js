const { test } = require('node:test')
const assert = require('node:assert/strict')
const title = require('./titles.js')

test('trims titles', () => assert.equal(title('  a  '), 'a'))
test('keeps single spaces', () => assert.equal(title('a b'), 'a b'))
test('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))
