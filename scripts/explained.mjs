// What a file offers to the others, and whether it says it (#718). An editor shows the comment of a
// function to whoever calls it, so each exported one says there what its name and its types do not. An
// export that nobody uses looks like a promise and is none. It reads the text, as the layers do, because
// a parser would be a dependency for these rules.
import { globSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Other programs read these, so a contract that nobody imports here is still a promise. */
const PUBLISHED = /^src\/contracts\//
const READERS = [
  'src/**/*.ts',
  'adapters/**/*.ts',
  'test/**/*.ts',
  'measure/**/*.ts',
  'scripts/*.mjs',
]

const EXPORT =
  /^export (?:declare )?(?:abstract )?(async function\*?|function\*?|class|const|let|interface|type|enum) (\w+)(.*)$/
/** A constant that is a function: what follows its name opens the parameters, or is the only one. */
const ARROW = /^(?:: [^=]*(?:=>[^=]*)*)? = (?:async )?(?:<|\(|\w+ =>|function\b)/

/** Whether the parameters that open here end in an arrow, and are not only a value in brackets. */
function isArrow(text, from) {
  if (/^(?:async )?(?:\w+ =>|function\b|<)/.test(text.slice(from, from + 200))) return true
  let at = text.indexOf('(', from)
  let depth = 0
  for (; at < text.length; at += 1) {
    if ('([{'.includes(text[at])) depth += 1
    if (')]}'.includes(text[at])) depth -= 1
    if (!depth) break
  }
  return /^\s*(?:=>|:\s[^=;]*?(?:=>|=\s*>))/.test(text.slice(at + 1, at + 400))
}

/** Everything that a file exports by its name, with the comment that an editor would show for it. */
export function exportsOf(text) {
  const lines = text.split('\n')
  let offset = 0
  return lines.flatMap((line, index) => {
    const from = offset
    offset += line.length + 1
    const [, word, name, rest] = EXPORT.exec(line) ?? []
    if (!name) return []
    let kind = word.includes('function') ? 'function' : word
    if (kind === 'const') {
      const equals = ARROW.exec(rest)
        ? from + line.length - rest.length + rest.indexOf(' = ') + 3
        : 0
      if (equals && isArrow(text, equals)) kind = 'function'
    }
    let comment = null
    if (/\*\/\s*$/.test(lines[index - 1] ?? '')) {
      let start = index - 1
      while (start > 0 && !/^\s*\/\*/.test(lines[start])) start -= 1
      if (/^\/\*\*/.test(lines[start]))
        comment = lines
          .slice(start, index)
          .map((part) => part.replace(/^\s*(?:\/\*\*|\*(?!\/))\s?/, '').replace(/\s*\*\/\s*$/, ''))
          .join(' ')
          .trim()
    }
    return [{ kind, name, line: index + 1, comment }]
  })
}

/** Words that are in every comment and say nothing of this one. */
const EMPTY = new Set(
  `a an the of for to in on at by with from and or is are be it its this that these those which what
  given when if whether get gets getter set sets setter return returns returned check checks do does
  function method class helper value values object data new function's here`.split(/\s+/),
)
const wordsOf = (text) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[a-z]+/g) ?? []
/** Close enough for a plural and a verb: "reads the runs" repeats readRun. */
const stem = (word) => word.replace(/(?:ies|es|s|ing|ed|y|e)$/, '')

/** Whether a comment tells nothing that the name did not say already. */
export function repeatsName(name, comment) {
  const known = new Set(wordsOf(name).map(stem))
  const added = wordsOf(comment).filter((word) => !EMPTY.has(word) && !known.has(stem(word)))
  return new Set(added).size < 2
}

/** An editor shows a comment alone, so "The same for a goal" says nothing: the same as what? */
export const needsAnother = (comment) => /^The same\b(?![^.]*`)/.test(comment)

const NAMED =
  /(?:^|\n)(?:import|export)\s+(?:type\s+)?(?:\w+,\s*)?\{([^}]*)\}\s+from\s+'(\.[^']+)'/g
const WHOLE = /(?:import|export)\s+\*(?:\s+as\s+(\w+))?\s+from\s+'(\.[^']+)'/g
const LOADED = /import(?:<[^>]*>)?\(\s*'(\.[^']+)'\s*\)/g

/** The names of each file that some other file uses. */
function usedNames(root, files) {
  const used = new Map()
  const whole = new Map()
  const add = (map, file, value) => map.set(file, (map.get(file) ?? new Set()).add(value))
  for (const from of files) {
    const text = readFileSync(join(root, from), 'utf8')
    const target = (path) => posix.join(posix.dirname(from), path).replace(/\.js$/, '.ts')
    for (const [, names, path] of text.matchAll(NAMED))
      for (const name of names.split(','))
        add(
          used,
          target(path),
          name
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)[0],
        )
    // All of the file is at hand there, so what counts is each name that the text has.
    for (const [, , path] of text.matchAll(WHOLE)) add(whole, target(path), text)
    for (const [, path] of text.matchAll(LOADED)) add(whole, target(path), text)
  }
  return (file, name) =>
    Boolean(used.get(file)?.has(name)) ||
    [...(whole.get(file) ?? [])].some((text) => new RegExp(`\\b${name}\\b`).test(text))
}

/** Every export that is not explained, or that is not needed, or an empty list. */
export function explainedProblems(root) {
  const read = (globs) =>
    globSync(globs, { cwd: root })
      .map((file) => file.replaceAll('\\', '/'))
      .sort()
  const isUsed = usedNames(root, read(READERS))
  return read(READERS.slice(0, 2)).flatMap((file) =>
    exportsOf(readFileSync(join(root, file), 'utf8')).flatMap(({ kind, name, line, comment }) => {
      const at = `${file}:${line} ${name}`
      if (!PUBLISHED.test(file) && !isUsed(file, name))
        return [`${at} is exported, and no other file uses it.\nNext: take the word export away.`]
      if (kind !== 'function' && kind !== 'class') return []
      if (!comment)
        return [
          `${at} has no comment that an editor can show.\nNext: say above it, in /** */, what it guarantees, when it refuses, or why it exists.`,
        ]
      if (needsAnother(comment))
        return [
          `${at} has a comment that needs the one of another function.\nNext: say what it is the same as, because an editor shows it alone.`,
        ]
      return repeatsName(name, comment)
        ? [`${at} has a comment that only repeats its name.\nNext: say what the name does not.`]
        : []
    }),
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = explainedProblems(dirname(import.meta.dirname))
  if (problems.length) {
    console.log(problems.join('\n'))
    process.exitCode = 1
  }
}
