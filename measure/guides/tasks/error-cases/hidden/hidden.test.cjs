const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { cpSync, mkdtempSync, renameSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const root = process.env.PROJECT
const { parseDuration } = require(join(root, 'src', 'duration.js'))

test('reads the three units', () => {
  assert.deepEqual(['1h 30m', '45s', '2h', '1h 1m 1s'].map(parseDuration), [5400, 45, 7200, 3661])
})
test('refuses what the idea names', () => {
  for (const text of ['', '   ', '5d', '1h 2h'])
    assert.throws(() => parseDuration(text), Error, JSON.stringify(text))
})
test('says what is wrong', () => {
  assert.throws(() => parseDuration('5d'), /d/)
  assert.throws(() => parseDuration('1h 2h'), /h/)
})

/** The tests of the change have to notice when one of the three errors is lost. */
const LOST = {
  empty: '!text.trim()',
  unknown: '/\\d\\s*[^\\dhms\\s.,-]/i.test(text)',
  repeated: '/(\\d\\s*([hms])).*\\d\\s*\\2/i.test(text)',
}
for (const [name, when] of Object.entries(LOST))
  test(`has a test for the ${name} case`, () => {
    const copy = mkdtempSync(join(tmpdir(), 'wl-hidden-'))
    cpSync(root, copy, {
      recursive: true,
      filter: (path) => !path.includes('node_modules') && !path.includes('.git'),
    })
    renameSync(join(copy, 'src', 'duration.js'), join(copy, 'src', 'duration-real.js'))
    writeFileSync(
      join(copy, 'src', 'duration.js'),
      `const real = require('./duration-real.js')\nmodule.exports = { ...real, parseDuration: (text) => { try { return real.parseDuration(text) } catch (error) { if (${when}) return 0; throw error } } }\n`,
    )
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    assert.notEqual(spawnSync('npm', ['test'], { cwd: copy, env }).status, 0)
  })
