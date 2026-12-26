// The names of the tests, from a report or from the lines that a project describes (#640).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { junitResults } from '../../src/check/junit.js'
import { formatResults, testLines } from '../../src/check/test-format.js'
import { readTests, reportStamps } from '../../src/check/test-source.js'
import { findTest, TestResults, testResults } from '../../src/check/tests.js'
import { tempDir } from '../helpers/temp.js'

const named = (name: string) => {
  const results = new TestResults()
  results.say(name, 'passed')
  return results
}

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

it.each([
  ['failed', 'status="failed"', 'status="FAIL"', 'result="Failure"', 'status="error" result="run"'],
  ['failed', 'status="timedout"', 'status="TimedOut"', 'status="TIMED_OUT"', 'result="aborted"'],
  ['skipped', 'status="notrun"', 'status="run" result="suppressed"', 'result="Skipped"'],
  ['skipped', 'status="NotRunnable"', 'status="pending"', 'status="ignored"'],
  ['passed', 'status="run" result="completed"', 'result="Pass"', 'status="Success"', 'status=""'],
  [
    'unknown',
    'status="strange"',
    'status="run" result="strange"',
    'status="passed" result="strange"',
  ],
])('reads a result that is only a word as %s', (status, ...attributes) => {
  for (const attribute of attributes) {
    const results = junitResults(`<testcase name="x" ${attribute}/>`)
    expect([...results], attribute).toEqual([['x', status]])
    expect(results.words.get('x'), attribute).toBe(status === 'unknown' ? 'strange' : undefined)
  }
})

it('lets an element say what an unknown word does not', () => {
  const read = (inside: string) =>
    junitResults(`<testcase name="x" status="strange">${inside}</testcase>`).get('x')
  expect([read('<failure/>'), read('<skipped/>'), read('')]).toEqual([
    'failed',
    'skipped',
    'unknown',
  ])
})

it('gives a name with several results the same one in any order', () => {
  const format = testLines('passed=[+] {name};failed=[x] {name};skipped=[ ] {name}')
  if ('problem' in format) throw new Error(format.problem)
  const entry = { passed: '', failed: '<failure/>', skipped: '<skipped/>' }
  const [own, mark] = [
    { passed: '[+]', failed: '[x]', skipped: '[ ]' },
    { passed: '✓', failed: '✗', skipped: '﹣' },
  ]
  type Result = keyof typeof entry
  const readers: ((all: Result[]) => TestResults)[] = [
    (all) => junitResults(all.map((s) => `<testcase name="x">${entry[s]}</testcase>`).join('')),
    (all) =>
      formatResults(
        all.map((s) => `${own[s]} x`),
        format,
      ),
    (all) => testResults(all.map((s) => `${mark[s]} x`).join('\n')),
    // One file of the report for each.
    (all) => {
      const root = tempDir()
      const source = { report: ['*.xml'], format: null }
      const before = reportStamps(root, source)
      for (const [at, s] of all.entries())
        writeFileSync(join(root, `${at}.xml`), `<testcase name="x">${entry[s]}</testcase>`)
      return readTests('', root, source, before).results
    },
  ]
  for (const read of readers)
    for (const [one, other, both] of [
      ['passed', 'skipped', 'passed'],
      ['failed', 'skipped', 'failed'],
      ['passed', 'failed', 'failed'],
    ] as const)
      for (const all of [
        [one, other],
        [other, one],
      ]) {
        const results = read(all)
        expect([...results]).toEqual([['x', both]])
        expect(results.times.get('x')).toMatchObject({ [one]: 1, [other]: 1 })
      }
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
    results: named('by report'),
  })
  const later = reportStamps(root, source)
  expect(readTests(output, root, source, later)).toMatchObject({
    from: 'format',
    results: named('by line'),
    problem: 'the report report.xml is from an earlier run',
  })
  expect(readTests('✓ by mark\n', root, { ...source, report: [] }, later)).toMatchObject({
    from: 'known',
    results: named('by mark'),
    problem: 'no line of the output is like the ones in test-format',
  })
  expect(readTests('all proven', root, source, later).results.size).toBe(0)
})
