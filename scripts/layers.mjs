// The layers of the source: what each folder can import (#711). It reads the text of the imports, which the
// formatter keeps in one shape, because a dependency tool would bring more than this one rule needs.
import { globSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'

const LAYERS = ['base', 'state', 'parts', 'commands']
const EXPLAINED = `Choose one layer for it in scripts/layers.json:
  base      contracts, errors, arguments, output, Git, files and processes. It imports only the base.
  state     the records: writing, reading and projecting them. It imports the base.
  parts     what wl knows how to do. They import the base, the state and other parts.
  commands  the entries of the terminal. They import everything.`
const IMPORT =
  /^(?:import|export)\s+(type\s+)?(\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+(?:,\s*\{[^}]*\})?)\s+from\s+'(\.[^']+)'/gm
const OTHER = /\bimport\(\s*'(\.[^']+)'\s*\)|^import\s+'(\.[^']+)'/gm

/** The folder that a file counts for. A file that is directly in src is a folder of its own. */
const folderOf = (file) =>
  file.startsWith('src/') ? (file.split('/')[1] ?? '') : (file.split('/')[0] ?? '')

/** Only names that disappear when the code runs, so nothing is loaded for them. */
const onlyTypes = (type, names) =>
  Boolean(type) ||
  (names.startsWith('{') &&
    names
      .slice(1, -1)
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
      .every((name) => name.startsWith('type ')))

function readImports(root, files) {
  const known = new Set(files)
  return files.flatMap((from) => {
    const text = readFileSync(join(root, from), 'utf8')
    const found = [
      ...[...text.matchAll(IMPORT)].map(([, type, names, path]) => ({
        path,
        type: onlyTypes(type, names),
      })),
      ...[...text.matchAll(OTHER)].map(([, called, plain]) => ({
        path: called ?? plain,
        type: false,
      })),
    ]
    return found.flatMap(({ path, type }) => {
      const to = posix.join(posix.dirname(from), path).replace(/\.js$/, '.ts')
      return known.has(to) ? [{ from, to, type }] : []
    })
  })
}

/** Groups of files where each one can reach the others through its imports. */
function circles(files, imports) {
  const next = new Map(files.map((file) => [file, []]))
  for (const { from, to } of imports) next.get(from).push(to)
  const order = new Map()
  const lowest = new Map()
  const open = []
  const groups = []
  const visit = (file) => {
    order.set(file, order.size)
    lowest.set(file, order.get(file))
    open.push(file)
    for (const other of next.get(file)) {
      if (!order.has(other)) visit(other)
      if (open.includes(other)) lowest.set(file, Math.min(lowest.get(file), lowest.get(other)))
    }
    if (lowest.get(file) !== order.get(file)) return
    const group = open.splice(open.indexOf(file))
    if (group.length > 1) groups.push(group.sort())
  }
  for (const file of files) if (!order.has(file)) visit(file)
  return groups
}

/** Every reason why the source does not follow its layers, or an empty list. */
export function layerProblems(root) {
  const { layers, both } = JSON.parse(readFileSync(join(root, 'scripts/layers.json'), 'utf8'))
  const files = globSync(['src/**/*.ts', 'adapters/**/*.ts'], { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  const folders = [...new Set(files.map(folderOf))].sort()
  const problems = [
    ...folders
      .filter((folder) => !LAYERS.includes(layers[folder]))
      .map((folder) => `src/${folder} has no layer. ${EXPLAINED}`),
    ...Object.keys(layers)
      .filter((folder) => !folders.includes(folder))
      .map((folder) => `${folder} is in scripts/layers.json and has no files. Take it out.`),
  ]
  if (problems.length) return problems

  // The entry of a command lives beside the part it calls, so its name says that it is one.
  const layerOf = (file) => {
    const layer = layers[folderOf(file)]
    return layer === 'parts' && /(?:^|[/-])command\.ts$/.test(file) ? 'commands' : layer
  }
  const imports = readImports(root, files)
  for (const { from, to } of imports)
    if (LAYERS.indexOf(layerOf(to)) > LAYERS.indexOf(layerOf(from)))
      problems.push(
        `${from} (${layerOf(from)}) imports ${to} (${layerOf(to)}), which is a layer above. Move what it needs down, or the caller up.`,
      )

  // A type brings nothing when the code runs, so it neither closes a circle nor ties two folders.
  const running = imports.filter(({ type }) => !type)
  for (const group of circles(files, running))
    problems.push(
      `These files import each other in a circle: ${group.join(', ')}. Move what they share to a file of its own.`,
    )

  const uses = new Map()
  for (const { from, to } of running) {
    if (layerOf(from) !== 'parts' || layerOf(to) !== 'parts') continue
    const pair = `${folderOf(from)} ${folderOf(to)}`
    if (folderOf(from) !== folderOf(to) && !uses.has(pair)) uses.set(pair, `${from} > ${to}`)
  }
  const mutual = new Map()
  for (const [pair, example] of uses) {
    const [one, other] = pair.split(' ')
    const back = uses.get(`${other} ${one}`)
    if (one < other && back) mutual.set(pair, [example, back])
  }
  for (const [pair, examples] of mutual)
    if (!both[pair]?.trim())
      problems.push(
        `${pair.replace(' ', ' and ')} import each other: ${examples.join(', ')}. Use one direction, or move what they share to a third folder.`,
      )
  for (const pair of Object.keys(both))
    if (!mutual.has(pair))
      problems.push(
        `${pair.replace(' ', ' and ')} no longer import each other. Take the pair out of scripts/layers.json, so that it cannot come back.`,
      )
  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = layerProblems(dirname(import.meta.dirname))
  if (problems.length) {
    console.log(problems.join('\n'))
    process.exitCode = 1
  }
}
