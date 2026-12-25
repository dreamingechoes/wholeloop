// Reads the names of the tests in a report with the JUnit format, which most tools of any language can
// write (#640). It takes the few facts that a criterion needs, so it is not an XML parser.
import type { TestStatus } from './tests.js'

const ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^'">])*?`
const CASE = new RegExp(`<testcase\\b(${ATTRIBUTES})(?:/>|>([\\s\\S]*?)</testcase>)`, 'g')
const NAMED: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }

const decoded = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null
    if (code === null) return NAMED[name] ?? whole
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

export function junitResults(xml: string): Map<string, TestStatus> {
  const results = new Map<string, TestStatus>()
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
    const status: TestStatus = /<(?:failure|error)\b/.test(inside)
      ? 'failed'
      : /<skipped\b/.test(inside) || /^(?:skipped|disabled|notrun|ignored)$/i.test(of('status'))
        ? 'skipped'
        : 'passed'
    if (results.get(full) !== 'failed') results.set(full, status)
  }
  return results
}
