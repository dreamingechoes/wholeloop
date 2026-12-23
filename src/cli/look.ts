// How the text of any command looks in a person's own terminal (#488). It gets the plain text and
// only adds colour and line breaks, so a command has one text and nobody else sees a difference.
import { styleText } from 'node:util'
import { COMMANDS } from './commands.js'

/** Colour has four meanings, and bold makes something easy to find. */
const STYLES = {
  right: 'green',
  needs: 'yellow',
  wrong: 'red',
  secondary: 'dim',
  strong: 'bold',
} as const
export type Style = keyof typeof STYLES

export const styled = (style: Style, text: string) =>
  // Whoever asks has already decided that the text goes to a terminal with colours.
  styleText(STYLES[style], text, { validateStream: false })

type Range = readonly [start: number, end: number]

interface Known {
  words: Set<string>
  valued: Set<string>
}
let known: Map<string, Known> | undefined
/**
 * What each command accepts, read from its forms: the words after its name and its flags. Read at
 * the first use, because most runs of wl have no terminal of a person.
 */
function knownCommands(): Map<string, Known> {
  known ??= new Map(
    Object.entries(COMMANDS).map(([name, { usage }]) => [
      name,
      {
        words: new Set(
          usage.flatMap((form) => /^wl [a-z]+ ([a-z|-]+)/.exec(form)?.[1]?.split('|') ?? []),
        ),
        valued: new Set(
          usage.flatMap((form) =>
            [...form.matchAll(/(--[a-z-]+) (?=[<"'a-z])/g)].map(([, flag = '']) => flag),
          ),
        ),
      },
    ]),
  )
  return known
}
/** Only the forms that messages name, so that a sentence about git is not taken for a command. */
const OTHERS =
  /(?<![\w./-])(?:git (?:add|commit|push|pull|worktree|switch|checkout|merge|fetch|remote|rm|init|config|rebase|show|diff)|npm (?:install|i|ci|run|test|link)|npx [\w@]\S*|(?:gh|glab) (?:auth|issue|pr|mr|api|run)|node \S+\.[cm]?js|curl -)(?![\w-])/g
/** How a client starts a skill, with the piece of work or the idea that follows. */
const SKILLS =
  /(?<![\w./-])[/$@]?wl-(?:build|discover|frame|learn|plan|review|rollout)(?![\w-])(?: (?:<[^>]*>|[a-z0-9]+(?:-[a-z0-9]+)*(?=$|[.,;:)]| \()))?/g
const WORD = /^ (?:"[^"]*"|'[^']*'|<[^>]*>|\[[^\]]*\]|[^\s"'<[]\S*)/
const JOINS = /^ (?:or|and|to|then|in|if|first|again|for|once|after|before|with|when|by|as|where)\b/

/** Where the command that starts here ends. Its arguments are what its forms say. */
function endOfWl(line: string, start: number, name: string): number {
  const accepts = knownCommands().get(name)
  // A plain word at the end of a line is an argument of a command to run, and not of a sentence.
  const given = /(?:^\s*|[:,(] ?|\b(?:run|with|then|or|is|as) )$/i.test(line.slice(0, start))
  let end = start + `wl ${name}`.length
  let first = true
  let value = false
  for (;;) {
    const word = WORD.exec(line.slice(end))?.[0]
    if (!word) return end
    const text = word.slice(1).replace(/[.,;:)]+$/, '')
    const last = end + word.length === line.length
    const argument =
      value ||
      (first && accepts?.words.has(text)) ||
      /^(?:--|["'<[])/.test(text) ||
      /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(text) ||
      /^[a-z-]+=\S/.test(text) ||
      (last && given && /^[a-z0-9-]+$/.test(text) && text === word.slice(1))
    if (!argument || !text) return end
    end += 1 + text.length
    if (text.length + 1 < word.length) return end
    value = accepts?.valued.has(text) ?? false
    first = false
  }
}

function endOfOther(line: string, from: number): number {
  // The match can stop inside a word, such as the first flag of curl, or at the end of a sentence.
  let end = from + (/^\S*/.exec(line.slice(from))?.[0].length ?? 0)
  const closed = /[.,;:)]+$/.exec(line.slice(0, end))
  if (closed) return closed.index
  for (;;) {
    const rest = line.slice(end)
    const word = JOINS.test(rest) || rest.startsWith(' (') ? undefined : WORD.exec(rest)?.[0]
    if (!word) return end
    const text = word.replace(/[.,;:)]+$/, '')
    end += text.length
    if (text.length < word.length) return end
  }
}

/** The commands of a line, which a person copies whole. */
export function commandsIn(line: string): Range[] {
  // A binding shows a command of the person, which can be any.
  if (/: command · | · prepares /.test(line))
    return [
      ...line.matchAll(/(?<=: command · | · prepares ).+?(?= · (?:selects|prepares) |$)/g),
    ].map((match) => [match.index, match.index + match[0].length])
  const found: Range[] = []
  for (const match of line.matchAll(/(?<![\w./-])wl ([a-z]+)(?![\w-])/g))
    if (
      knownCommands().has(match[1] ?? '') &&
      !line.slice(match.index).startsWith(`wl ${match[1]}:`)
    )
      found.push([match.index, endOfWl(line, match.index, match[1] ?? '')])
  for (const match of line.matchAll(SKILLS))
    found.push([match.index, match.index + match[0].length])
  for (const match of line.matchAll(OTHERS))
    if (!found.some(([start, end]) => match.index >= start && match.index < end))
      found.push([match.index, endOfOther(line, match.index + match[0].length)])
  return found
}

/** A path can have a space in a folder with a name of its own, such as Application Support. */
const PATHS = /(?<=^|[\s("'])(?:~|\.\.?)?\/(?:[^\s/]+(?: [A-Z][^\s/;,]*)*\/)+[^\s/]*/g
export const pathsIn = (line: string): Range[] =>
  [...line.matchAll(PATHS)].map((match) => [match.index, match.index + match[0].length])

const NEEDS = /^(?:Waiting for|In the way|Stopped by|Worth a look)/

/** The style of each part of a line. A later part wins over an earlier one. */
function stylesOf(line: string, next: string | undefined): [Range, Style][] {
  const found: [Range, Style][] = []
  const mark = (match: RegExpExecArray | null, style: Style) => {
    const text = match?.[1]
    if (!match || text === undefined) return
    const start = match.index + match[0].indexOf(text)
    found.push([[start, start + text.length], style])
  }
  const indent = /^ */.exec(line)?.[0].length ?? 0
  const nextIndent = /^ */.exec(next ?? '')?.[0].length ?? 0
  // A sentence with its command under it is not one.
  const heading = next?.trim() && nextIndent > indent && !/^\s*[✓✗·-] |\.$/.test(line)
  if (heading && !/ {2,}\S/.test(line.trim())) {
    const empty = next?.trim() === 'Nothing.'
    found.push([[0, line.length], NEEDS.test(line.trim()) && !empty ? 'needs' : 'strong'])
  }
  if (indent) {
    // The first column has the name of the row. A log starts with the time.
    mark(/^ +(?:[✓✗·] )?(?:\d\d:\d\d {2})?(\S+(?: \S+)*)(?= {2,}\S)/.exec(line), 'strong')
    mark(/^ +(\d\d:\d\d) {2}/.exec(line), 'secondary')
    mark(/\S {1,2}(\([^()]*\))$/.exec(line), 'secondary')
  }
  for (const range of commandsIn(line)) found.push([range, 'strong'])
  mark(/^\s*[✓✗] .*? {2,}(\d+(?:\.\d+)?s)$/.exec(line), 'secondary')
  mark(/^\s*(✓)/.exec(line), 'right')
  mark(/^\s*(✗)/.exec(line), 'wrong')
  mark(/^\s*(·) /.exec(line), 'secondary')
  mark(/^(PASS)\b/.exec(line), 'right')
  mark(/^(FAIL)\b/.exec(line), 'wrong')
  mark(/(?:^|\s)(Next:)/.exec(line), 'needs')
  return found
}

/** Where the text of a broken line goes on: under its last column, or under its own start. */
function hangOf(line: string, columns: number, whole: readonly Range[]): number {
  const start = /^\s*(?:(?:[✓✗·-]|\d+\.) )?/.exec(line)?.[0].length ?? 0
  const column = [...line.matchAll(/\S {2,}(?=\S)/g)]
    .map((match) => match.index + match[0].length)
    .filter((at) => at <= columns / 2 && !whole.some(([from, to]) => at > from && at < to))
    .at(-1)
  return Math.min(column ?? start, Math.floor(columns / 2))
}

function lookLine(line: string, next: string | undefined, columns: number): string {
  if (!line.trim()) return line
  const whole = [...commandsIn(line), ...pathsIn(line)]
  const styles: (Style | undefined)[] = new Array(line.length)
  for (const [[start, end], style] of stylesOf(line, next)) styles.fill(style, start, end)
  const paint = (start: number, end: number) => {
    let text = ''
    for (let at = start; at < end; ) {
      const style = styles[at]
      let to = at + 1
      while (to < end && styles[to] === style) to += 1
      const part = line.slice(at, to)
      text += style ? styled(style, part) : part
      at = to
    }
    return text
  }
  const hang = hangOf(line, columns, whole)
  const lines: string[] = []
  let from = 0
  /** The last place where the line can break: the space before a word that did not fit yet. */
  let room = columns
  let last = 0
  const spaces = [...line.matchAll(/ +/g)].filter(
    ({ index }) => index > 0 && !whole.some(([start, end]) => index > start && index < end),
  )
  const stops = [...spaces.map((match) => [match.index, match.index + match[0].length] as const)]
  stops.push([line.length, line.length])
  let resume = 0
  for (const [end, after] of stops) {
    // A break before the column where the text goes on would only leave a row almost empty.
    if (end - from > room && last > from && resume > hang) {
      lines.push(paint(from, last))
      from = resume
      room = columns - hang
    }
    last = end
    resume = after
  }
  lines.push(paint(from, line.length))
  return lines.join(`\n${' '.repeat(hang)}`)
}

/** The same words with colour, in lines that fit. A path or a command that is longer stays whole. */
export function look(text: string, columns: number): string {
  const lines = text.split('\n')
  return lines.map((line, index) => lookLine(line, lines[index + 1], columns)).join('\n')
}
