// How long a file and a function can be (#713). Nobody decides to have a function of 900 lines: it grows a
// few at a time, and no review sees it. It reads the text, because the formatter always closes a function
// at the column where it began, and a parser would be a dependency for this one rule.
import { globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const FILE_LIMIT = 600
const FUNCTION_LIMIT = 150
const LIST = 'scripts/sizes.json'

const column = (line) => line.length - line.trimStart().length
/** What opens a block and is not a function. */
const CONTROL = /^\s*(?:\} )?(?:if|for|while|switch|catch|else|try|finally|do|class|interface)\b/
/** The last line of a signature: a function, a method or an arrow with its body. */
const OPENS = /(?:=>\s*(?:[{([]+)?|\)(?:: .+)? \{|\}>? \{)$/

/** The line where the signature that ends here began, which has the same column. */
function beginning(lines, end) {
  let start = end
  while (/^\s*[)}\]]/.test(lines[start]) && start > 0) {
    const at = column(lines[start])
    start -= 1
    while (start > 0 && (!lines[start].trim() || column(lines[start]) > at)) start -= 1
  }
  return start
}

/** The line where the body that opens here ends. */
function ending(lines, open) {
  const at = column(lines[open])
  const closes = !/=>$/.test(lines[open])
  let end = open + 1
  while (end < lines.length && (!lines[end].trim() || column(lines[end]) > at)) end += 1
  if (closes) return end
  // Without a bracket to close it, the body ends at its last line with text.
  do end -= 1
  while (!lines[end].trim())
  return end
}

const nameOf = (line) =>
  (/\bfunction\*? (\w+)/.exec(line) ??
    /^\s*(?:export )?(?:const|let) (\w+)/.exec(line) ??
    /^\s*(?:async |get |set )*['"]?([\w.-]+)['"]?\s*(?:<[^(]*>)?[(:=]/.exec(line))?.[1] ??
  'a callback'

/** Every function of a file with its name, its first line and how many lines it has. */
export function functionsOf(text) {
  const lines = text.split('\n')
  return lines.flatMap((line, open) => {
    if (!OPENS.test(line)) return []
    const start = beginning(lines, open)
    if (CONTROL.test(line) || CONTROL.test(lines[start])) return []
    return [{ name: nameOf(lines[start]), line: start + 1, lines: ending(lines, open) - start + 1 }]
  })
}

/** Every file and every function over its limit, by the name that the list gives it. */
export function longOnes(root) {
  const files = {}
  const functions = {}
  for (const found of globSync(['src/**/*.*', 'adapters/**/*.*'], { cwd: root }).sort()) {
    const file = found.replaceAll('\\', '/')
    if (!/\.(?:[cm]?[jt]s|css|html)$/.test(file)) continue
    const text = readFileSync(join(root, file), 'utf8')
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
    if (lines > FILE_LIMIT) files[file] = lines
    if (/s$/.test(file) && !file.endsWith('.css'))
      for (const { name, lines } of functionsOf(text))
        if (lines > FUNCTION_LIMIT)
          functions[`${file} ${name}`] = Math.max(lines, functions[`${file} ${name}`] ?? 0)
  }
  return { files, functions }
}

const NEXT = {
  files: 'Next: move one of its responsibilities to a file of its own.',
  functions: 'Next: move one of its steps to a function of its own.',
}

/** Every reason why something is too long, or an empty list. */
export function sizeProblems(root) {
  const list = JSON.parse(readFileSync(join(root, LIST), 'utf8'))
  const found = longOnes(root)
  return ['files', 'functions'].flatMap((kind) => {
    const limit = kind === 'files' ? FILE_LIMIT : FUNCTION_LIMIT
    const said = (key) => (kind === 'files' ? key : key.replace(/ (.*)$/, ': $1'))
    return [
      ...Object.entries(found[kind]).flatMap(([key, lines]) => {
        const listed = list[kind][key]
        if (listed === undefined)
          return [`${said(key)} has ${lines} lines, and the limit is ${limit}.\n${NEXT[kind]}`]
        if (lines > listed)
          return [
            `${said(key)} has ${lines} lines, and it can only become smaller than the ${listed} it had.\n${NEXT[kind]}`,
          ]
        return lines < listed
          ? [
              `${said(key)} has ${lines} lines now, instead of ${listed}.\nNext: write ${lines} in ${LIST}, so that it cannot grow back.`,
            ]
          : []
      }),
      ...Object.keys(list[kind])
        .filter((key) => found[kind][key] === undefined)
        .map(
          (key) =>
            `${said(key)} is within the limit of ${limit} lines, or no longer there.\nNext: take it out of ${LIST}, so that it cannot come back.`,
        ),
    ]
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = sizeProblems(dirname(import.meta.dirname))
  if (problems.length) {
    console.log(problems.join('\n'))
    process.exitCode = 1
  }
}
