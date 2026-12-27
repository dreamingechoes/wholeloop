// The commands inside a sentence that wl wrote, so that each one can be copied by itself. The
// sentence is always shown too, so a command that is not found here is never lost.

/** Two spaces separate a command from what it does. */
const TOKEN = / (?! )("(?:\\.|[^"\\])*"|'(?:[^']|'\\'')*'|<[^>]*>|[^\s"'<]+)/y
/** Words that go on with the sentence after a command. No slug, path or value of wl is one. */
const PROSE = new Set(
  'and or with to in on once when then again after until if for from by has is shows tells it at the so'.split(
    ' ',
  ),
)
const END = /[.,;:)]+$/

/** The `wl` commands of a sentence, in order. It only reads them. */
export function commandsIn(text: string): string[] {
  const found: string[] = []
  const start = /(?:^|[\s(])wl(?= [a-z])/g
  while (start.exec(text)) {
    let command = 'wl'
    let ended = false
    TOKEN.lastIndex = start.lastIndex
    while (!ended) {
      const at = TOKEN.lastIndex
      const token = TOKEN.exec(text)?.[1]
      if (!token || PROSE.has(token) || token.startsWith('(')) {
        TOKEN.lastIndex = at
        break
      }
      const quoted = /^["'<]/.test(token)
      const word = quoted ? token : token.replace(END, '')
      if (word) command += ` ${word}`
      // The full stop after a quoted value is a token of its own, which adds nothing.
      ended = !quoted && END.test(token)
      start.lastIndex = TOKEN.lastIndex
    }
    // With its name alone, the sentence is about the command and does not ask to run it.
    if (command.split(' ').length > 2 && !found.includes(command)) found.push(command)
  }
  return found
}
