// The rules that say which signals deserve a task. A person writes them once and can read why each one
// matched. A model is not asked, because it could choose differently on each reading (#551).
import type { Signal } from './parse.js'

const NUMBERS = ['count', 'people'] as const
const DATES = ['firstSeen', 'lastSeen'] as const
const TEXTS = ['id', 'title', 'location', 'url'] as const
export const RULE_FIELDS = [...NUMBERS, ...DATES, ...TEXTS, 'labels'] as const
type RuleField = (typeof RULE_FIELDS)[number]
/** What a rule can look at. The text of `details` is long and written by anybody, so it cannot. */
type Subject = Partial<Pick<Signal, RuleField>>

const COMPARE = ['>=', '<=', '!=', '=', '>', '<'] as const
type Operator = (typeof COMPARE)[number] | 'has'
interface Comparison {
  field: RuleField
  operator: Operator
  value: string
}
export type Rule =
  | Comparison
  | { not: Rule }
  | { all: readonly [Rule, Rule] }
  | { any: readonly [Rule, Rule] }

const LONGEST = 500
const TOKEN = /\s*(?:([()])|(>=|<=|!=|=|>|<)|"([^"]*)"|'([^']*)'|([^\s()"'<>=!]+))/y

type Token = { text: string; kind: 'sign' | 'text' | 'word' }

function tokensOf(text: string): Token[] {
  const tokens: Token[] = []
  TOKEN.lastIndex = 0
  while (text.slice(TOKEN.lastIndex).trim()) {
    const at = TOKEN.lastIndex
    const [, bracket, operator, double, single, word] = TOKEN.exec(text) ?? []
    const sign = bracket ?? operator
    if (sign) tokens.push({ text: sign, kind: 'sign' })
    else if (word) tokens.push({ text: word, kind: 'word' })
    else if (double !== undefined || single !== undefined)
      tokens.push({ text: double ?? single ?? '', kind: 'text' })
    else throw new Error(`it cannot be read from ${text.slice(at).trim().slice(0, 20)}`)
  }
  return tokens
}

const isIn = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value)

function comparison(field: string, operator: string, value: string): Comparison {
  if (!isIn(RULE_FIELDS, field))
    throw new Error(`${field} is not a field. The fields are ${RULE_FIELDS.join(', ')}`)
  if (operator !== 'has' && !isIn(COMPARE, operator))
    throw new Error(`after ${field} it needs has, ${COMPARE.join(', ')}`)
  if (isIn(NUMBERS, field)) {
    if (operator === 'has') throw new Error(`${field} is a number, so it cannot have a text`)
    if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error(`${field} needs a number, not ${value}`)
  } else if (isIn(DATES, field)) {
    if (operator === 'has') throw new Error(`${field} is a date, so it cannot have a text`)
    if (!/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(Date.parse(value)))
      throw new Error(`${field} needs a date such as 2027-01-31, not ${value}`)
  } else {
    if (field === 'labels' && operator !== 'has')
      throw new Error('labels is a list, so it needs has, as in labels has billing')
    if (!['has', '=', '!='].includes(operator))
      throw new Error(`${field} is a text, so it needs has, = or !=`)
    if (!value.trim()) throw new Error(`${field} needs a text to look for`)
  }
  return { field, operator, value }
}

/** Reads `people >= 5 or count >= 50 and not labels has test`. `and` goes before `or`. */
export function parseRule(text: string): { rule: Rule } | { problem: string } {
  try {
    if (text.length > LONGEST) throw new Error(`it is longer than ${LONGEST} characters`)
    const tokens = tokensOf(text)
    let at = 0
    const word = (name: string) => {
      const { kind, text } = tokens[at] ?? {}
      if (kind !== 'word' || text !== name) return false
      at += 1
      return true
    }
    const sign = (name: string) => {
      const { kind, text } = tokens[at] ?? {}
      if (kind !== 'sign' || text !== name) return false
      at += 1
      return true
    }
    const one = (): Rule => {
      if (word('not')) return { not: one() }
      if (sign('(')) {
        const inside = either()
        if (!sign(')')) throw new Error('a ( has no )')
        return inside
      }
      const [field, operator, value] = tokens.slice(at, at + 3)
      if (!field) throw new Error('it ends where a comparison was expected')
      if (field.kind !== 'word') throw new Error(`${field.text} is not a field`)
      if (!operator || !value || value.kind === 'sign')
        throw new Error(`${field.text} needs a comparison, as in people >= 5`)
      at += 3
      return comparison(field.text, operator.text, value.text)
    }
    const both = (): Rule => {
      const first = one()
      return word('and') ? { all: [first, both()] } : first
    }
    const either = (): Rule => {
      const first = both()
      return word('or') ? { any: [first, either()] } : first
    }
    const rule = either()
    const rest = tokens[at]
    if (rest)
      throw new Error(`${rest.text} was not expected there. Join comparisons with and or or`)
    return { rule }
  } catch (error) {
    return { problem: (error as Error).message }
  }
}

const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** Null when the signal does not have the field, because nobody knows then. */
function compare({ field, operator, value }: Comparison, subject: Subject): boolean | null {
  // A source without labels for something says that it has none.
  if (field === 'labels') return (subject.labels ?? []).some((label) => same(label, value))
  const given = subject[field]
  if (given === undefined) return null
  if (typeof given === 'string' && !isIn(DATES, field)) {
    if (operator === 'has') return given.toLowerCase().includes(value.toLowerCase())
    return same(given, value) === (operator === '=')
  }
  const date = isIn(DATES, field)
  // A day alone is compared with a day, so = means that day and not its first millisecond.
  const [left, right] =
    date && value.length === 10
      ? [Date.parse(String(given).slice(0, 10)), Date.parse(value)]
      : date
        ? [Date.parse(String(given)), Date.parse(value)]
        : [Number(given), Number(value)]
  if (operator === '>=') return left >= right
  if (operator === '<=') return left <= right
  if (operator === '>') return left > right
  if (operator === '<') return left < right
  return (left === right) === (operator === '=')
}

/** True, false, or null when a missing field leaves it open. What is not known is never a yes. */
export function decide(rule: Rule, subject: Subject): boolean | null {
  if ('not' in rule) {
    const inside = decide(rule.not, subject)
    return inside === null ? null : !inside
  }
  if ('all' in rule) {
    const [one, other] = rule.all.map((part) => decide(part, subject))
    return one === false || other === false ? false : one && other ? true : null
  }
  if ('any' in rule) {
    const [one, other] = rule.any.map((part) => decide(part, subject))
    return one || other ? true : one === false && other === false ? false : null
  }
  return compare(rule, subject)
}

const fieldsOf = (rule: Rule): RuleField[] =>
  'field' in rule
    ? [rule.field]
    : 'not' in rule
      ? fieldsOf(rule.not)
      : ('all' in rule ? rule.all : rule.any).flatMap(fieldsOf)

/** The values that a rule looked at, for somebody who wants to know why. */
export function valuesSeen(rule: Rule, subject: Subject): string {
  return [...new Set(fieldsOf(rule))]
    .map((field) => {
      const given = subject[field]
      if (field === 'labels')
        return subject.labels?.length
          ? `labels are ${subject.labels.join(', ')}`
          : 'it has no labels'
      return given === undefined ? `it does not say its ${field}` : `${field} is ${given}`
    })
    .join(', ')
}
