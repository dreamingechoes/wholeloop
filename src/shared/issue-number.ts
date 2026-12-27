// The number of an issue, as a person, a spec or a code host writes it.

/** A positive issue number, or null when the text is not one. */
export function parseIssue(value: string): number | null {
  const number = Number(value)
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(number) ? number : null
}
