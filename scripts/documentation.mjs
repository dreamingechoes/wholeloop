// Build the command reference from the CLI's actual help and keep the two interface blocks and
// local documentation links checkable without a documentation-site dependency.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { definitions } from './definitions.mjs'
import { anchorOf, documentPages, missingPages, pageDocument, pageProblems } from './pages.mjs'

const COMMANDS = 'docs/reference/commands.md'
/** What each example of the reference printed in the invented project of its test. */
const EXAMPLES = 'docs/reference/examples.json'
const SKILLS = 'docs/reference/skills.md'
const INTERFACES = 'docs/extending/interfaces.md'

const pageOf = (name) => `docs/reference/commands/${name}.md`
const cell = (text) => text.replaceAll('|', '\\|')

const CODES = [
  ['0', 'It was done.'],
  ['2', 'It was not called as it should. The message has the form that fits.'],
  ['3', 'It could not start: something has to come first, and the message says what.'],
  ['4', 'A fault of `wl`.'],
]

/** Every command with one line, under the moment when somebody needs it. */
export function commandDocument(commands, moments) {
  return [
    '# Commands',
    '',
    'Every command has a page with its forms, its options and an example. `wl <command> --help` has the same in the terminal.',
    '',
    ...moments.flatMap(({ title, commands: names }) => [
      `## ${title}`,
      '',
      '| Command | What it does |',
      '| --- | --- |',
      ...names.map(
        (name) => `| [\`wl ${name}\`](commands/${name}.md) | ${commands[name].summary} |`,
      ),
      '',
    ]),
    '## What all of them share',
    '',
    '| Option | What it does |',
    '| --- | --- |',
    '| `--help` | Shows the forms of the command, or the options of one form after its name |',
    '| `--json` | Prints one object with a `schema`, for a script. [The contracts](contracts.md) say how it changes |',
    '| `--in <project>` | Goes before the command, and says in which project it acts |',
    '| `--seen <moment>` | Goes before the command. It does nothing when the work went on since then |',
    '',
    'Every command ends with one of these codes. The page of each one says what 1 means there.',
    '',
    '| Code | What it means |',
    '| --- | --- |',
    ...CODES.map(([code, text]) => `| ${code} | ${text} |`),
    '',
    'From a client, use [the skill of the step](skills.md): the model runs these commands for you.',
    '',
  ].join('\n')
}

/** One form: how it is written, what each option decides and what a real call prints. */
function formLines(name, form, only, examples) {
  const output = form.example && examples[form.example]
  return [
    ...(only ? [] : [`## ${`wl ${name} ${form.name}`.trim()}`, '']),
    form.does,
    '',
    '```text',
    ...form.lines,
    '```',
    '',
    ...(form.explained.length
      ? [
          '| Option | What it does |',
          '| --- | --- |',
          ...form.explained.map(({ option, text }) => `| \`${cell(option)}\` | ${cell(text)} |`),
          '',
        ]
      : []),
    ...(form.schemas?.length
      ? [
          `\`--json\` prints ${form.schemas.map((schema) => `\`wholeloop/${schema}\``).join(' or ')}.`,
          '',
        ]
      : []),
    ...(output === undefined
      ? []
      : ['```text', `$ ${form.example}`, ...output.split('\n'), '```', '']),
  ]
}

/** The page of a command, from the text beside its code and from examples that were run. */
export function commandPage(name, { summary, negative, forms }, examples) {
  return [
    `# wl ${name}`,
    '',
    `${summary}.`,
    '',
    ...forms.flatMap((form) => formLines(name, form, forms.length === 1, examples)),
    '## How it ends',
    '',
    '| Code | What it means |',
    '| --- | --- |',
    ...[...CODES.slice(0, 1), ...(negative ? [['1', negative]] : []), ...CODES.slice(1)].map(
      ([code, text]) => `| ${code} | ${text} |`,
    ),
    '',
  ].join('\n')
}

/** What the generated pages should be, by their path. */
function commandPages(root, commands, moments) {
  const file = join(root, EXAMPLES)
  const examples = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return [
    [COMMANDS, commandDocument(commands, moments)],
    ...Object.entries(commands).map(([name, command]) => [
      pageOf(name),
      commandPage(name, command, examples),
    ]),
  ]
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
    ...[
      'README.md',
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'adapters/README.md',
    ].filter((file) => existsSync(join(root, file))),
    ...documentPages(root),
  ]
}

const read = (root, path) => readFileSync(join(root, path), 'utf8')

/** The rows of the settings pages: each setting with what it takes, its default and who sets it. */
function settingRows(root) {
  return documentPages(root)
    .filter((path) => path.startsWith('docs/reference/settings/'))
    .flatMap((path) =>
      proseLines(read(root, path)).flatMap((line) => {
        const [, first = '', , takes = '', value, who] = line.split(/(?<!\\)\|/)
        const key = /^ `([a-z][a-z-]*)` $/.exec(first)?.[1]
        return key && who ? [{ path, key, takes, value: value.trim(), who: who.trim() }] : []
      }),
    )
}

/** What the pages say about the settings, against the code that has them. */
export function settingProblems(root, settings) {
  const rows = settingRows(root)
  const missing = Object.keys(settings)
    .filter((key) => rows.filter((row) => row.key === key).length !== 1)
    .map((key) => `The setting ${key} needs one row in one page of docs/reference/settings/.`)
  const wrong = rows.flatMap(({ path, key, takes, value, who }) => {
    const setting = settings[key]
    if (!setting) return [`${path} explains ${key}, which is not a setting.`]
    // A value that has no place in a table is in a block of code of the same page.
    const written = value.replaceAll('`', '')
    const known =
      written === setting.default ||
      (setting.default === '' && value === 'Unset') ||
      (value === 'The usual names' &&
        setting.default.split(',').every((one) => read(root, path).includes(one)))
    const example = / as in `([^`]+)`/.exec(takes)?.[1] ?? /`([^`]+)`/.exec(takes)?.[1]
    return [
      ...(known ? [] : [`${path} says that ${key} is ${written}, and it is ${setting.default}.`]),
      ...(who === setting.who ? [] : [`${path} says ${who} for ${key}, and it is ${setting.who}.`]),
      ...(example === undefined
        ? [`${path} has no value for ${key} to copy.`]
        : setting.takes(example)
          ? []
          : [`${path} says that ${key} takes ${example}, and it does not.`]),
    ]
  })
  return [...missing, ...wrong]
}

/** The skills that the page of skills does not have, with what a person types in each client. */
export function skillProblems(root, skills) {
  const text = read(root, SKILLS)
  return Object.entries(skills).flatMap(([name, typed]) => [
    ...(text.includes(`\n## ${name}\n`) ? [] : [`${SKILLS} has no section for ${name}.`]),
    ...typed
      .filter((command) => !text.includes(`\`${command}\``))
      .map((command) => `${SKILLS} does not say that ${name} is ${command}.`),
  ])
}

export function documentationProblems(root, commands, moments) {
  const problems = []
  const generated = commandPages(root, commands, moments)
  for (const [path, text] of generated) {
    const found = existsSync(join(root, path)) ? read(root, path) : null
    if (found !== pageDocument(root, path, text))
      problems.push(`${path} is stale; run npm run docs.`)
  }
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
    ...pageProblems(root, [...generated.map(([path]) => path), INTERFACES]),
    ...missingPages(
      root,
      ['src', 'adapters', 'skills', 'guides'].filter((folder) => existsSync(join(root, folder))),
    ),
    ...documents(root).flatMap((file) => brokenLinks(root, file, read(root, file))),
  ]
}

/** The commands as the code has them. They are TypeScript, so they are bundled to be read here. */
async function fromCode(root) {
  const folder = mkdtempSync(join(tmpdir(), 'wl-docs-'))
  try {
    const outfile = join(folder, 'described.mjs')
    await build({
      entryPoints: [join(root, 'src/cli/described.ts')],
      ...{ bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error' },
      define: definitions(root),
    })
    return await import(pathToFileURL(outfile).href)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const interfaces = extensionDocument(
    read(root, INTERFACES),
    read(root, 'src/install/adapter.ts'),
    read(root, 'schemas/recipe@1.json'),
  )
  const { DESCRIBED, MOMENTS } = await fromCode(root)
  mkdirSync(join(root, 'docs/reference/commands'), { recursive: true })
  for (const [path, text] of commandPages(root, DESCRIBED, MOMENTS))
    writeFileSync(join(root, path), text)
  writeFileSync(join(root, INTERFACES), interfaces)
  for (const path of documentPages(root))
    writeFileSync(join(root, path), pageDocument(root, path, read(root, path)))
}
