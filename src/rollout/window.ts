// How long the numbers of a step look back, from the words of the measurement plan. A number of one day
// that is read two hours after a step is still about the step before (#647).
const HOURS: Record<string, number> = { hour: 1, day: 24, week: 7 * 24, month: 30 * 24 }
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, seven: 7 }

/** The hours of a window, or null when its words do not say a time. */
export function windowHours(text: string | null | undefined): number | null {
  const [, amount = '', unit = ''] =
    /\b(\d+(?:\.\d+)?|an?|one|two|three|seven)[\s-]*(hour|day|week|month)s?\b/i.exec(text ?? '') ??
    /\b()(hour|day|week|month)\b/i.exec(text ?? '') ??
    []
  const hours = HOURS[unit.toLowerCase()]
  if (!hours) return null
  return hours * (amount ? (WORDS[amount.toLowerCase()] ?? Number(amount)) : 1)
}
