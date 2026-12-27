// The commands that a pipeline runs, read as text (#639). It is not a YAML parser: a pipeline can be of any
// host, and a line that is not understood is only one command less to propose.

/** The keys that hold commands in the files of the usual hosts, inline, as a block or as a list. */
const COMMANDS = /^(\s*)(- +)?(?:run|script|before_script|command|commands)\s*:\s*(.*)$/
const BLOCK = /^[|>][-+\d]*\s*(?:#.*)?$/

const indent = (line: string) => line.length - line.trimStart().length
/** Where the text of a line starts once the dash of its list is left out. */
const column = (line: string) => indent(line) + (/^\s*(- +)/.exec(line)?.[1]?.length ?? 0)
const unquoted = (text: string) => /^(["'])(.*)\1$/.exec(text.trim())?.[2] ?? text.trim()

/** The lines that belong to the same step or job as this one. */
function around(lines: readonly string[], index: number): [from: number, to: number] {
  const at = column(lines[index] ?? '')
  const inside = (line: string) => !line.trim() || indent(line) >= at
  let from = index
  // The dash of a list starts its item, and what is over it belongs to another one.
  while (from > 0 && indent(lines[from] ?? '') >= at && inside(lines[from - 1] ?? '')) from--
  const above = lines[from - 1] ?? ''
  if (from > 0 && indent(lines[from] ?? '') >= at && /^\s*- /.test(above) && column(above) === at)
    from--
  let to = index
  while (to < lines.length - 1 && inside(lines[to + 1] ?? '')) to++
  return [from, to]
}

/** The line that this one is written under, such as the env of a variable. */
function parent(lines: readonly string[], index: number): number {
  const at = column(lines[index] ?? '')
  for (let above = index - 1; above >= 0; above--) {
    const line = lines[above] ?? ''
    if (line.trim() && column(line) < at) return above
  }
  return index
}

/** The lines whose commands need something that only the host has: a service or a secret. */
function outOfReach(lines: readonly string[]): Set<number> {
  const found = new Set<number>()
  for (const [index, line] of lines.entries()) {
    const service = /^\s*services\s*:/.test(line)
    if (!service && !/\bsecrets\./.test(line)) continue
    const [from, to] = around(lines, service ? index : parent(lines, index))
    for (let at = from; at <= to; at++) found.add(at)
  }
  return found
}

/** A script line by line, with a line that goes on in the next one joined to it. */
const scriptLines = (text: string) =>
  text
    .replace(/\s*\\\n\s*/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))

/** Each command where it runs: a cd before it, or the folder that its step names. */
function placed(script: readonly string[], folder?: string): string[] {
  let where = folder
  const found: string[] = []
  for (const line of script) {
    const moved = /^cd +([\w./-]+)$/.exec(line)?.[1]
    if (moved) where = where ? `${where}/${moved}` : moved
    else found.push(where && where !== '.' ? `cd ${where} && ${line}` : line)
  }
  return found
}

/** The commands, in order. They are only proposed: whoever calls it runs none. */
export function pipelineCommands(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const hidden = outOfReach(lines)
  const found: string[] = []
  for (const [index, line] of lines.entries()) {
    const key = COMMANDS.exec(line)
    if (!key || hidden.has(index)) continue
    const at = column(line)
    const value = (key[3] ?? '').trim()
    const under: string[] = []
    for (let next = index + 1; next < lines.length; next++) {
      const one = lines[next] ?? ''
      // A list can be written at the same column as its key.
      if (one.trim() && indent(one) <= at && !(indent(one) === at && /^\s*- /.test(one))) break
      under.push(one)
    }
    const [from, to] = around(lines, index)
    const folder = lines
      .slice(from, to + 1)
      .map((one) => /^\s*(?:- +)?working-directory\s*:\s*(.+)$/.exec(one)?.[1])
      .find(Boolean)
    const script = BLOCK.test(value)
      ? value.startsWith('>')
        ? [
            under
              .map((one) => one.trim())
              .join(' ')
              .trim(),
          ]
        : scriptLines(under.join('\n'))
      : value
        ? [unquoted(value)]
        : under.flatMap((one) => {
            const item = /^\s*- +(.+)$/.exec(one)?.[1]
            return item && !/^[\w-]+\s*:(?:\s|$)/.test(item) ? [unquoted(item)] : []
          })
    found.push(...placed(script, folder && unquoted(folder)))
  }
  // The pipelines that are a program and not a document name each command as sh '<command>'.
  for (const [, , command = ''] of text.matchAll(/\bsh\s*\(?\s*(["'])(.+?)\1/g)) found.push(command)
  return found
}
