// Test names read from what each runner really prints when its output is captured (#38).
import { describe, expect, it } from 'vitest'
import { findTest, testResults } from '../../src/check/tests.js'

const outputs: Record<string, string> = {
  'node --test': `> test
> node --test

✔ collapses spaces (0.372958ms)
✖ keeps single spaces (0.422709ms)
﹣ trims tabs (0.047ms) # SKIP
▶ suite
  ✔ nested pass (0.046416ms)
✔ suite (0.142333ms)
ℹ tests 4
ℹ fail 1

✖ failing tests:

test at t.test.js:4:1
✖ keeps single spaces (0.422709ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:`,
  'node --test, TAP': `TAP version 13
# Subtest: collapses spaces
ok 1 - collapses spaces
  ---
  duration_ms: 0.4
  ...
not ok 2 - keeps single spaces
ok 3 - trims tabs # SKIP
# Subtest: suite
    ok 1 - nested pass
ok 4 - suite
1..4`,
  'Vitest, verbose': ` RUN  v5.1.2 /repo

 ✓ test/titles.test.ts > titles > collapses spaces 1ms
 × test/titles.test.ts > titles > keeps single spaces 3ms
   → expected 'a  b' to be 'a b'
 ↓ test/titles.test.ts > titles > trims tabs
 ✓ test/titles.test.ts > titles > nested pass 0ms

 Test Files  1 failed (1)`,
  'Jest, verbose': `PASS src/titles.test.js
  titles
    ✓ collapses spaces (3 ms)
    ✕ keeps single spaces (2 ms)
    ○ skipped trims tabs
    ✓ nested pass (1 ms)`,
  'pytest -v': `============================= test session starts ==============================
tests/test_titles.py::test_collapses_spaces PASSED                       [ 25%]
tests/test_titles.py::test_keeps_single_spaces FAILED                    [ 50%]
tests/test_titles.py::test_trims_tabs SKIPPED (not yet)                  [ 75%]
tests/test_titles.py::TestSuite::test_nested_pass PASSED                 [100%]`,
}

const names: Record<string, [passed: string, failed: string, skipped: string, nested: string]> = {
  pytest: [
    'test_collapses_spaces',
    'test_keeps_single_spaces',
    'test_trims_tabs',
    'test_nested_pass',
  ],
  other: ['collapses spaces', 'keeps single spaces', 'trims tabs', 'nested pass'],
}

describe.each(Object.keys(outputs))('%s', (runner) => {
  const results = testResults(outputs[runner] ?? '')
  const [passed, failed, skipped, nested] = names[runner === 'pytest -v' ? 'pytest' : 'other'] ?? []

  it.each([
    ['a passing test', passed, 'passed'],
    ['a failing test, even when listed again with the failures', failed, 'failed'],
    ['a skipped test', skipped, 'skipped'],
    ['a test inside a suite, by its own name', nested, 'passed'],
    ['a test that never ran', 'collapses tabs', null],
    ['part of a name, which never matches', 'collapses', null],
  ])('finds %s', (_case, name, status) => {
    expect(findTest(results, name ?? '')).toBe(status)
  })
})

describe('output that names no test', () => {
  it.each([
    ['Vitest, default reporter', ' Test Files  1 passed (1)\n      Tests  8 passed (8)'],
    ['a dot reporter', '....\n4 passing'],
    ['a type checker', 'Found 0 errors.'],
  ])('%s yields no results', (_name, output) => {
    expect(testResults(output).size).toBe(0)
  })
})
