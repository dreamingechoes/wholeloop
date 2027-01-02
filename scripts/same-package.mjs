// Compares two files of npm, letter by letter: npm run same-package -- <candidate.tgz> <version.tgz>. What was
// tried for weeks and what people install are two files, and this says whether anything else is different (#817).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const LIST = fileURLToPath(new URL('may-differ.json', import.meta.url))
/** What changes what a model or a project does. A word in one of these is as much as a line of code. */
const NEVER = ['skills/', 'guides/', 'recipes/', 'adapters/', 'schemas/', 'conventions/']
const BLOCK = 512

const text = (part) => part.toString('utf8').replace(/\0[\s\S]*$/, '')
const octal = (part) => Number.parseInt(text(part).trim() || '0', 8)

/** The fields of an extended header, where a long path is written. */
function extended(body) {
  const fields = {}
  for (let at = 0; at < body.length; ) {
    const length = Number.parseInt(body.toString('utf8', at, body.indexOf(0x20, at)), 10)
    if (!(length > 0)) throw new Error('One of the files has a header that cannot be read.')
    const [name, ...value] = body
      .toString('utf8', body.indexOf(0x20, at) + 1, at + length - 1)
      .split('=')
    fields[name] = value.join('=')
    at += length
  }
  return fields
}

/** Every entry of a package, read here so that nothing of it is ever written on the disk. */
export function entriesOf(file) {
  const tar = gunzipSync(readFileSync(file))
  const entries = new Map()
  let next = {}
  for (let at = 0; at + BLOCK <= tar.length; ) {
    const head = tar.subarray(at, at + BLOCK)
    if (head.every((byte) => byte === 0)) break
    const size = octal(head.subarray(124, 136))
    const kind = String.fromCharCode(head[156] || 0x30)
    const body = tar.subarray(at + BLOCK, at + BLOCK + size)
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK
    if (kind === 'x') {
      next = extended(body)
      continue
    }
    // The other way of writing a long path, which some programs use.
    if (kind === 'L' || kind === 'K') {
      next[kind === 'L' ? 'path' : 'linkpath'] = text(body)
      continue
    }
    const folder = text(head.subarray(345, 500))
    const path = next.path ?? [folder, text(head.subarray(0, 100))].filter(Boolean).join('/')
    const link = next.linkpath ?? text(head.subarray(157, 257))
    next = {}
    if (entries.has(path)) throw new Error(`${file} has ${path} twice.`)
    entries.set(path, { kind, mode: octal(head.subarray(100, 108)) & 0o777, link, body })
  }
  return entries
}

const versionOf = (file, entries) => {
  const manifest = entries.get('package/package.json')
  if (!manifest) throw new Error(`${file} is not a package of npm.`)
  return JSON.parse(manifest.body.toString('utf8')).version
}

/** The list of what can differ, when it is one that can be trusted. */
export function allowedIn(list) {
  for (const [path, { what, why }] of Object.entries(list)) {
    if (NEVER.some((folder) => path.startsWith(folder)))
      throw new Error(`${path} can never differ: it changes what wl does.`)
    if (!['number', 'page'].includes(what) || !why)
      throw new Error(`${path} needs what can differ, number or page, and why.`)
  }
  return list
}

/** Each difference between two packages, and whether it was accepted before looking. */
export function differences(before, after, list) {
  const [a, b] = [before, after].map(entriesOf)
  const [from, to] = [versionOf(before, a), versionOf(after, b)]
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort()
  const found = paths.flatMap((path) => {
    const [one, other] = [a.get(path), b.get(path)]
    const name = path.replace(/^package\//, '')
    const say = (how, accepted = false) => [{ path: name, how, accepted }]
    if (!one) return say('new')
    if (!other) return say('missing')
    if (one.kind !== other.kind || one.link !== other.link) return say('another kind of file')
    if (one.mode !== other.mode)
      return say(`permission ${one.mode.toString(8)}, and now ${other.mode.toString(8)}`)
    if (one.body.equals(other.body)) return []
    const rule = Object.hasOwn(list, name) ? list[name].what : undefined
    // The number of the first is written as the second one, and never both as a third. In that way a 1.0.0 that was
    // already there, such as the one of a format, is not taken for the number of the version.
    const same = one.body.toString('latin1').replaceAll(from, to) === other.body.toString('latin1')
    if (same && rule) return say('the number of the version', true)
    return say(
      same ? 'the number of the version, in a file without it' : 'its content',
      rule === 'page',
    )
  })
  return { from, to, files: paths.length, found }
}

const sum = (file) => createHash('sha512').update(readFileSync(file)).digest('base64')

/** What goes with the release, so that anybody can do the same and read the same. */
export function report(before, after, list) {
  const { from, to, files, found } = differences(before, after, list)
  const wrong = found.filter(({ accepted }) => !accepted)
  return {
    same: wrong.length === 0,
    lines: [
      `Compared ${from} with ${to}: ${files} files.`,
      '',
      `- ${from}: sha512-${sum(before)}`,
      `- ${to}: sha512-${sum(after)}`,
      '',
      ...(found.length
        ? [
            '| File | What is different | Accepted before |',
            '| --- | --- | --- |',
            ...found.map(
              ({ path, how, accepted }) =>
                `| \`${path}\` | ${how} | ${accepted ? 'Yes' : '**No**'} |`,
            ),
          ]
        : ['Nothing is different.']),
      '',
      wrong.length
        ? `SAME FAIL: ${wrong.length} ${wrong.length === 1 ? 'difference was' : 'differences were'} not accepted. This is another candidate.`
        : 'SAME PASS',
    ],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [before, after] = process.argv.slice(2)
  if (!before || !after) {
    console.error('Usage: npm run same-package -- <candidate.tgz> <version.tgz>')
    process.exitCode = 2
  } else
    try {
      const { same, lines } = report(
        before,
        after,
        allowedIn(JSON.parse(readFileSync(LIST, 'utf8'))),
      )
      console.log(lines.join('\n'))
      process.exitCode = same ? 0 : 1
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    }
}
