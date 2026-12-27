// Reads the names of the tests in a report with the JUnit format, which most tools of any language can
// write (#640). It takes the few facts that a criterion needs, so it is not an XML parser.
import { TestResults, type TestStatus } from './tests.js'

const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^'">])*?`
const CASE = new RegExp(`<testcase\\b(${ATTRIBUTES})(?:/>|>([\\s\\S]*?)</testcase>)`, 'g')
const NAMED: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }

// Tools that say the result as a word use one of these, in "status" or in "result". Some say "run" or
// "completed" for every test, and tell a failure with an element.
const FAILED =
  /^(?:fail(?:ed|ure|ing)?|err(?:or(?:ed)?)?|broken|ko|not ?ok|panick?ed|crash(?:ed)?|abort(?:ed)?|interrupted|cancell?ed|time(?:d)? ?out|unexpected ?(?:success|pass(?:ed)?))$/
const SKIPPED =
  /^(?:skip(?:ped)?|disabled|not ?(?:run|runnable|executed)|ignored?|pending|todo|suppressed|inconclusive|excluded|deselected|x ?fail(?:ed)?|expected ?fail(?:ure|ed)?)$/
const PASSED = /^(?:|pass(?:ed|ing)?|ok|success(?:ful)?|succeeded|run|completed?|executed|done)$/

/** The word as the lists have it, whether it is written as "timed out", "TIMED_OUT" or "TimedOut". */
const word = (text: string) =>
  text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[\s_-]+/g, ' ')
    .toLowerCase()

const decoded = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null
    if (code === null) return NAMED[name] ?? whole
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

/**
 * The tests of a JUnit report with their result. One with a state that `wl` does not know does not
 * count as passed.
 */
export function junitResults(xml: string): TestResults {
  const results = new TestResults()
  // What a test printed can have any text, also the one of another result.
  const text = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  for (const [, attributes = '', inside = ''] of text.matchAll(CASE)) {
    const of = (name: string) => {
      const [, double, single] =
        new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes) ?? []
      return decoded(double ?? single ?? '').trim()
    }
    const name = of('name')
    if (!name) continue
    const where = of('file') || of('classname')
    const full = where && where !== name ? `${where} > ${name}` : name
    const said = [of('status'), of('result')]
    const is = (words: RegExp) => said.some((one) => words.test(word(one)))
    const strange = said.find((one) => ![FAILED, SKIPPED, PASSED].some((w) => w.test(word(one))))
    const status: TestStatus =
      /<(?:failure|error)\b/.test(inside) || is(FAILED)
        ? 'failed'
        : /<skipped\b/.test(inside) || is(SKIPPED)
          ? 'skipped'
          : strange
            ? 'unknown'
            : 'passed'
    results.say(full, status)
    if (status === 'unknown' && strange) results.words.set(full, strange)
  }
  return results
}
