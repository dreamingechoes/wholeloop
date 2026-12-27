// What a person can choose to hear, and the hours in which they hear nothing (#550). The settings read it
// too, so it depends on nothing else.

/**
 * What a notice can be about. A person names these in a setting, so a name that changes would
 * silence what they asked for.
 */
export const NOTICE_KINDS = [
  'parked',
  'policy',
  'paused',
  'review',
  'empty',
  'summary',
  'goal',
] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

const MINUTES = /^([01]\d|2[0-3]):([0-5]\d)$/

const minuteOf = (text: string) => {
  const [, hours, minutes] = MINUTES.exec(text) ?? []
  return hours === undefined ? undefined : Number(hours) * 60 + Number(minutes)
}

/**
 * The hours without notices, in minutes of the day, or undefined when the text is not two different
 * hours. They can pass midnight.
 */
export function quietHours(value: string): { from: number; to: number } | undefined {
  const parts = value.split('-').map((part) => minuteOf(part.trim()))
  const [from, to] = parts
  return parts.length !== 2 || from === undefined || to === undefined || from === to
    ? undefined
    : { from, to }
}

/** In the time of the machine. The hours can cross midnight, as most nights do. */
export function isQuiet(value: string, at: number): boolean {
  const hours = quietHours(value)
  if (!hours) return false
  const date = new Date(at)
  const minute = date.getHours() * 60 + date.getMinutes()
  const { from, to } = hours
  return from < to ? minute >= from && minute < to : minute >= from || minute < to
}
