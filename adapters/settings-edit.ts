// Adds one entry to a client's settings as text, so the person's order, spacing and comments stay
// as they are (#463). Parsing and writing the file again would lose all three. Each edit is one
// insertion: taking the same text out returns the file to what it was.

export interface Insertion {
  at: number
  text: string
}

interface Container {
  open: '{' | '['
  /** Just after its opening bracket. */
  start: number
  /** Just after its last value, or its start when it is empty. */
  last: number
  /** Whether a comma already follows the last value, as JSONC allows. */
  comma: boolean
}

/** Finds the object or array at a path of keys, or null when it is not there. */
export function container(text: string, path: readonly string[]): Container | null {
  let at = 0
  const skip = () => {
    for (;;) {
      const found = /^(?:\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/.exec(text.slice(at))
      if (!found) return
      at += found[0].length
    }
  }
  const token = (pattern: RegExp) => {
    const found = pattern.exec(text.slice(at))
    if (!found) throw new Error('unexpected text')
    at += found[0].length
    return found[0]
  }
  let result: Container | null = null
  const value = (here: readonly string[] | null) => {
    skip()
    const open = text[at]
    if (open === '"') return void token(/^"(?:\\[\s\S]|[^"\\])*"/)
    if (open !== '{' && open !== '[') return void token(/^[-+.\w]+/)
    at += 1
    const found: Container = { open, start: at, last: at, comma: false }
    for (;;) {
      skip()
      if (text[at] === (open === '{' ? '}' : ']')) break
      let next: readonly string[] | null = null
      if (open === '{') {
        const key = JSON.parse(token(/^"(?:\\[\s\S]|[^"\\])*"/))
        skip()
        token(/^:/)
        if (here && here[0] === key) next = here.slice(1)
      }
      value(next)
      found.last = at
      found.comma = false
      skip()
      if (text[at] === ',') {
        at += 1
        found.comma = true
      }
    }
    at += 1
    if (here && !here.length) result = found
  }
  try {
    value(path)
    skip()
    return at === text.length ? result : null
  } catch {
    return null
  }
}

/** The line break and indentation the container puts before each value, or nothing on one line. */
function gap(text: string, { start, last }: Container): string {
  return start === last ? '' : (/^\r?\n[ \t]*/.exec(text.slice(start))?.[0] ?? '')
}

/** One more value at the end of a container, where the last matching rule of a client wins. */
export function appended(text: string, found: Container, value: string): Insertion {
  const { start, last, comma } = found
  if (start === last) return { at: start, text: value }
  const space = gap(text, found) || ' '
  return comma
    ? { at: text.indexOf(',', last) + 1, text: `${space}${value}` }
    : { at: last, text: `,${space}${value}` }
}
