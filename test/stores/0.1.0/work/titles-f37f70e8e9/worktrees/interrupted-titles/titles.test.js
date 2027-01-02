const { test } = require('node:test')
const assert = require('node:assert/strict')
const title = require('./titles.js')

test('a title without spaces is kept', () => assert.equal(title('Report'), 'Report'))
test('one space is kept', () => assert.equal(title('Weekly report'), 'Weekly report'))
