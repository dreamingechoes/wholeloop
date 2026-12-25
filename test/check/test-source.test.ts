// The names of the tests, from a report or from the lines that a project describes (#640).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { junitResults } from '../../src/check/junit.js'
import { formatResults, testLines } from '../../src/check/test-format.js'
import { readTests, reportStamps } from '../../src/check/test-source.js'
import { findTest } from '../../src/check/tests.js'
import { tempDir } from '../helpers/temp.js'

it('reads the names and the results of a report', () => {
  const xml = `<?xml version="1.0"?>
<testsuites><testsuite name="titles">
  <!-- <testcase name="not a test"/> -->
  <testcase classname="app.Titles" name="trims &amp; keeps &#39;a&#39;" time="0.1"/>
  <testcase name='a > b' file="tests/order.zz"><system-out><![CDATA[</testcase><failure>]]></system-out></testcase>
  <testcase name="breaks"
    classname="app.Titles"><failure message="1 > 0">no</failure></testcase>
  <testcase name="stops"><error/></testcase>
  <testcase name="waits"><skipped/></testcase>
  <testcase name="is off" status="disabled"/>
  <testcase name="is retried"><flakyFailure>once</flakyFailure></testcase>
  <testcase name="twice"><failure/></testcase><testcase name="twice"/>
  <testcase name="is cut">
</testsuite></testsuites>`
  expect([...junitResults(xml)]).toEqual([
    ["app.Titles > trims & keeps 'a'", 'passed'],
    ['tests/order.zz > a > b', 'passed'],
    ['app.Titles > breaks', 'failed'],
    ['stops', 'failed'],
    ['waits', 'skipped'],
    ['is off', 'skipped'],
    ['is retried', 'passed'],
    ['twice', 'failed'],
  ])
  expect(findTest(junitResults(xml), 'a > b')).toBe('passed')
  expect(junitResults('not a report').size).toBe(0)
})

it('reads the lines that a project describes, and never a failure as a pass', () => {
  const format = testLines(
    'passed=[+] {name} ({any});failed=[+] {name} (broken);skipped=[ ] {name}',
  )
  if ('problem' in format) throw new Error(format.problem)
  const lines = ['  [+] trims (3 ticks)', '[+] keeps (broken)', '[ ]  waits', 'trims (3 ticks)', '']
  expect([...formatResults(lines, format)]).toEqual([
    ['trims', 'passed'],
    ['keeps', 'failed'],
    ['waits', 'skipped'],
  ])
})

it.each([
  ['', 'passed and of one that failed'],
  ['passed=DONE {name}', 'passed and of one that failed'],
  ['passed={name};failed=BROKEN {name}', 'a line for each result'],
  ['passed=DONE;failed=BROKEN {name}', 'a line for each result'],
  ['done=DONE {name};failed=BROKEN {name}', 'a line for each result'],
])('refuses the lines %j', (value, problem) => {
  expect(testLines(value)).toEqual({ problem: expect.stringContaining(problem) })
})

it('prefers what the project chose, and takes the known lines when that gives nothing', () => {
  const root = tempDir()
  const source = { report: ['report.xml'], format: 'passed=DONE {name};failed=BROKEN {name}' }
  const output = 'DONE by line\n✓ by mark\n'
  const before = reportStamps(root, source)
  writeFileSync(join(root, 'report.xml'), '<testcase name="by report"/>')
  expect(readTests(output, root, source, before)).toMatchObject({
    from: 'report',
    results: new Map([['by report', 'passed']]),
  })
  const later = reportStamps(root, source)
  expect(readTests(output, root, source, later)).toMatchObject({
    from: 'format',
    results: new Map([['by line', 'passed']]),
    problem: 'the report report.xml is from an earlier run',
  })
  expect(readTests('✓ by mark\n', root, { ...source, report: [] }, later)).toMatchObject({
    from: 'known',
    results: new Map([['by mark', 'passed']]),
    problem: 'no line of the output is like the ones in test-format',
  })
  expect(readTests('all proven', root, source, later).results.size).toBe(0)
})
