// The adapters share JSON-line framing, while each interprets its own native events.
type Fields = Record<string, unknown>
export const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
export const string = (value: unknown) => (typeof value === 'string' ? value : undefined)
export const message = (value: unknown) =>
  string(object(object(value)?.data)?.message) ?? string(object(value)?.message) ?? string(value)

export function* records(output: string) {
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      const row = object(JSON.parse(line))
      if (row) yield row
    } catch {
      // A diagnostic line or interrupted trailing record does not describe a native action.
    }
  }
}
