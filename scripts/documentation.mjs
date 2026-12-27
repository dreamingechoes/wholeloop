// Build the command reference from the CLI's actual help and keep the two interface blocks and
// local documentation links checkable without a documentation-site dependency.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { anchorOf, documentPages, missingPages, pageDocument, pageProblems } from './pages.mjs'

const COMMANDS = 'docs/reference/commands.md'
const INTERFACES = 'docs/extending/interfaces.md'

export function commandDocument(commands, moments) {
  return [
    '# Command reference',
    '',
    'Generated from the CLI usage. Run `npm run docs` after changing a command.',
    '',
    'Use `wl --help` for the command list, `wl <command> --help` for its usage, and `wl --version` for the installed version.',
    '',
    'From a client, use the skill of a step. For example, `wl view` in a terminal is `/wl-view` in Claude Code, `$wl-view` in Codex and `@wl-view` in OpenCode.',
    '',
    ...moments.flatMap(({ title, commands: names }) => [
      `## ${title}`,
      '',
      ...names.flatMap((name) => [
        `### wl ${name}`,
        '',
        commands[name].summary,
        '',
        '```text',
        ...commands[name].usage,
        '```',
        '',
      ]),
    ]),
  ].join('\n')
}

function block(text, name, language, content) {
  const start = `<!-- generated: ${name} -->`
  const end = `<!-- end: ${name} -->`
  const a = text.indexOf(start)
  const b = text.indexOf(end, a + start.length)
  if (a < 0 || b < 0) throw new Error(`Missing generated ${name} block in ${INTERFACES}`)
  return `${text.slice(0, a)}${start}\n\n\`\`\`${language}\n${content.trimEnd()}\n\`\`\`\n\n${text.slice(b)}`
}

export function extensionDocument(text, adapter, recipe) {
  return block(block(text, 'adapter', 'ts', adapter), 'recipe', 'json', recipe)
}

function proseLines(text) {
  let fence = ''
  return text.split(/\r?\n/).flatMap((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = ''
      return []
    }
    return fence ? [] : [line]
  })
}

function anchors(text) {
  const names = new Set()
  for (const line of proseLines(text)) {
    const title = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]
    if (!title) continue
    const slug = anchorOf(title)
    let name = slug
    for (let count = 1; names.has(name); count++) name = `${slug}-${count}`
    names.add(name)
  }
  return names
}

export function brokenLinks(root, file, text) {
  const result = []
  const links = /\[[^\]\n]+\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g
  const definitions = /^ {0,3}\[(?!\^)[^\]\n]+\]:\s*(?:<([^>\n]+)>|([^\s]+))/g
  for (const line of proseLines(text)) {
    for (const match of [...line.matchAll(links), ...line.matchAll(definitions)]) {
      const target = match[1] ?? match[2] ?? ''
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) continue
      try {
        const [rawPath, anchor] = target.split('#', 2)
        const path = decodeURIComponent((rawPath ?? '').split('?')[0])
        const decodedAnchor = anchor === undefined ? undefined : decodeURIComponent(anchor)
        const destination = path ? resolve(dirname(join(root, file)), path) : join(root, file)
        const inside = relative(root, destination)
        if (
          isAbsolute(inside) ||
          inside === '..' ||
          inside.startsWith('../') ||
          !existsSync(destination) ||
          (decodedAnchor && !anchors(readFileSync(destination, 'utf8')).has(decodedAnchor))
        )
          result.push(`${file}: ${target}`)
      } catch {
        result.push(`${file}: ${target}`)
      }
    }
  }
  return result
}

/** What has links to the pages, and the pages. */
function documents(root) {
  return [
    ...['README.md', 'adapters/README.md'].filter((file) => existsSync(join(root, file))),
    ...documentPages(root),
  ]
}

const read = (root, path) => readFileSync(join(root, path), 'utf8')

/** The settings that no page names as code. The generated reference has all of them, and explains none. */
export function undocumentedSettings(root, keys) {
  const named = new Set(
    documents(root)
      .filter((file) => file !== COMMANDS)
      .flatMap((file) => proseLines(read(root, file)))
      .flatMap((line) => line.match(/`[^`]+`/g) ?? [])
      .flatMap((code) => code.split(/[^\w.-]+/)),
  )
  return keys
    .filter((key) => !named.has(key))
    .map((key) => `No page of docs/ says what the setting ${key} decides.`)
}

export function documentationProblems(root, commands, moments) {
  const problems = []
  const expected = pageDocument(root, COMMANDS, commandDocument(commands, moments))
  if (read(root, COMMANDS) !== expected) problems.push(`${COMMANDS} is stale; run npm run docs.`)
  const extension = read(root, INTERFACES)
  if (
    extension !==
    extensionDocument(
      extension,
      read(root, 'src/install/adapter.ts'),
      read(root, 'schemas/recipe@1.json'),
    )
  )
    problems.push(`${INTERFACES} is stale; run npm run docs.`)
  return [
    ...problems,
    ...pageProblems(root, [COMMANDS, INTERFACES]),
    ...missingPages(
      root,
      ['src', 'adapters', 'skills', 'guides'].filter((folder) => existsSync(join(root, folder))),
    ),
    ...documents(root).flatMap((file) => brokenLinks(root, file, read(root, file))),
  ]
}

/** The forms as they are written, from the lines that the help breaks them into. */
function forms(lines) {
  const found = []
  for (const line of lines) {
    const text = line.trim()
    if (/^ {2}\S/.test(line)) {
      found.push(text)
      continue
    }
    const before = found.pop()
    // Only a list of names is broken without a space, always after its bar.
    found.push(`${before}${/\S\|$/.test(before) ? '' : ' '}${text}`)
  }
  return found
}

function cliCommands(root) {
  const help = (...args) =>
    execFileSync(process.execPath, [join(root, 'dist/wl.mjs'), ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trimEnd()
  const commands = {}
  const moments = []
  for (const line of help('--help').split('\n')) {
    const title = /^([A-Z][^:]+):$/.exec(line)?.[1]
    if (title) moments.push({ title, commands: [] })
    const [, name, summary] = /^ {2}([a-z][a-z-]*)\s+(.+)$/.exec(line) ?? []
    if (!name) continue
    moments.at(-1).commands.push(name)
    commands[name] = { summary, usage: forms(help(name, '--help').split('\n').slice(3)) }
  }
  return [commands, moments.filter((moment) => moment.commands.length)]
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const interfaces = extensionDocument(
    read(root, INTERFACES),
    read(root, 'src/install/adapter.ts'),
    read(root, 'schemas/recipe@1.json'),
  )
  writeFileSync(join(root, COMMANDS), commandDocument(...cliCommands(root)))
  writeFileSync(join(root, INTERFACES), interfaces)
  for (const path of documentPages(root))
    writeFileSync(join(root, path), pageDocument(root, path, read(root, path)))
}
