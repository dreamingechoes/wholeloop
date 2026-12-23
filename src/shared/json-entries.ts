// Commands of the team print their items in one of two forms, and every reader accepts both.

/** The entries of a JSON list, or of one JSON object per line. Null when it is neither. */
export function jsonEntries(text: string): unknown[] | null {
  const data = text.trim()
  if (!data) return []
  try {
    const entries: unknown = data.startsWith('[')
      ? JSON.parse(data)
      : data
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line))
    return Array.isArray(entries) ? entries : null
  } catch {
    return null
  }
}
