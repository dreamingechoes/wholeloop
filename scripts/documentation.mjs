// Build the command reference from the CLI's actual help and keep the two interface blocks and
// local documentation links checkable without a documentation-site dependency.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { definitions } from './definitions.mjs'
import { SITE } from './front-page.mjs'
import { anchorOf, documentPages, missingPages, pageDocument, pageProblems } from './pages.mjs'

const COMMANDS = 'docs/reference/commands.md'
const SKILLS = 'docs/reference/skills.md'
const INTERFACES = 'docs/reference/interfaces.md'
const STABILITY = 'docs/reference/stability.md'

const pageOf = (name) => `docs/reference/commands/${name}.md`
const cell = (text) => text.replaceAll('|', '\\|')

const CODES = [
  ['0', 'It was done.'],
  ['2', 'It was not called as it should. The message has the form that fits.'],
  ['3', 'It could not start: something has to come first, and the message says what.'],
  ['4', 'A fault of `wl`.'],
]
/** What to do after each code. After 1, the page of the command says it. */
const TO_DO = {
  0: 'Go on',
  2: 'Look at the form that the message shows',
  3: 'Do what the message says first, then run it again',
  4: '[Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints',
}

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

/** What a person writes in the page of a command. The rest comes from the code. */
const OWN = ['When you use it', 'In your client', 'In a terminal']
/** What each option of every command is for, so that nobody writes it forty times. */
const COMMON = { '--json': 'A script reads it' }
/** Where a page still has nothing that somebody wrote. */
const EMPTY = '…'

const marks = (name) => [`<!-- generated: ${name} -->`, `<!-- end: ${name} -->`]

/** What is between the marks of a part, or null when the page has no place for it. */
function between(text, name) {
  const [start, end] = marks(name)
  const from = text.indexOf(start)
  const to = text.indexOf(end, from)
  return from < 0 || to < 0 ? null : text.slice(from + start.length, to)
}

function within(text, name, lines) {
  const [start, end] = marks(name)
  const from = text.indexOf(start)
  const to = text.indexOf(end, from)
  if (from < 0 || to < 0) return text
  return `${text.slice(0, from)}${start}\n\n${lines.join('\n').trimEnd()}\n\n${text.slice(to)}`
}

/** The last column of each table, which a person writes, by the heading above it and the first cell. */
function lastCells(text) {
  const cells = new Map()
  let heading = ''
  for (const line of (text ?? '').split('\n')) {
    if (line.startsWith('### ')) heading = line.slice(4)
    const row = line.startsWith('| ') ? line.slice(2, -2).split(/ (?<!\\)\| /) : []
    if (row.length > 2) cells.set(`${heading} ${row[0]}`, row.at(-1))
  }
  return cells
}

const usageLines = ({ lines }) => ['```text', ...lines, '```', '']

/** One form: what it does, how it is written, and what each option decides. */
function formLines(name, form, only, said) {
  const title = only ? '' : `wl ${name} ${form.name}`.trim()
  return [
    ...(only ? [] : [`### ${title}`, '', form.does, '', ...usageLines(form)]),
    ...(form.explained.length
      ? [
          '| Option | What it does | When you want it |',
          '| --- | --- | --- |',
          ...form.explained.map(({ option, text }) => {
            const first = `\`${cell(option)}\``
            const when = COMMON[option] ?? said.get(`${title} ${first}`) ?? EMPTY
            return `| ${first} | ${cell(text)} | ${when} |`
          }),
          '',
        ]
      : []),
    ...(form.schemas?.length
      ? [
          `\`--json\` prints ${form.schemas.map((schema) => `\`wholeloop/${schema}\``).join(' or ')}.`,
          '',
        ]
      : []),
  ]
}

const newPage = (name) =>
  [
    `# wl ${name}`,
    `> **In short.** ${EMPTY}`,
    marks('usage').join('\n'),
    ...OWN.map((title) => `## ${title}\n\n${EMPTY}`),
    `## Options\n\n${marks('options').join('\n')}`,
    `## How it ends\n\n${marks('codes').join('\n')}`,
    `**Related:** ${EMPTY}`,
    '',
  ].join('\n\n')

/**
 * The page of a command: what `page` already says, with its forms, its options and its codes as the code
 * has them. What a person has to write there is left as an ellipsis, and the gate asks for it.
 */
export function commandPage(name, { negative, forms, class: given }, page = newPage(name)) {
  const only = forms.length === 1
  const options = lastCells(between(page, 'options'))
  const codes = lastCells(between(page, 'codes'))
  const usage = only
    ? usageLines(forms[0])
    : ['```text', ...forms.map((form) => `wl ${name} ${form.name}`.trim()), '```', '']
  if (given) usage.push(`**Class:** [${given}](../stability.md)`)
  return within(
    within(
      within(page, 'usage', usage),
      'options',
      forms.flatMap((form) => formLines(name, form, only, options)),
    ),
    'codes',
    [
      '| Code | What it means | What to do |',
      '| --- | --- | --- |',
      ...[...CODES.slice(0, 1), ...(negative ? [['1', negative]] : []), ...CODES.slice(1)].map(
        ([code, text]) =>
          `| ${code} | ${text} | ${TO_DO[code] ?? codes.get(` ${code}`) ?? EMPTY} |`,
      ),
    ],
  )
}

/** What is missing in the page of a command, or does not come from the code as it should. */
export function commandPageProblems(path, text) {
  const own = text.split('\n')
  const places = [
    '> **In short.** ',
    ...OWN.map((title) => `## ${title}`),
    '## Options',
    '## How it ends',
    '**Related:** ',
  ].map((start) => own.findIndex((line) => line.startsWith(start)))
  return [
    ...(places.every((place, index) => place > (places[index - 1] ?? -1))
      ? []
      : [
          `${path} needs, in this order: In short, ${OWN.join(', ')}, Options, How it ends, Related.`,
        ]),
    ...['usage', 'options', 'codes']
      .filter((name) => between(text, name) === null)
      .map((name) => `${path} has no place for its ${name}.`),
    // Inside of an example it says that lines were cut.
    ...proseLines(text)
      .filter(
        (line) => line === EMPTY || line.endsWith(` ${EMPTY}`) || line.endsWith(`| ${EMPTY} |`),
      )
      .map((line) => `${path} still needs its text: ${line}`),
  ]
}

/** What the generated pages should be, by their path. A page of a command keeps what a person wrote. */
function commandPages(root, commands, moments) {
  return [
    [COMMANDS, commandDocument(commands, moments)],
    ...Object.entries(commands).map(([name, command]) => {
      const path = pageOf(name)
      return [
        path,
        commandPage(name, command, existsSync(join(root, path)) ? read(root, path) : undefined),
      ]
    }),
  ]
}

/** Every kind of thing with a class, by the title of its part in the page that says them. */
const KINDS = {
  commands: 'Commands',
  skills: 'Skills',
  settings: 'Settings',
  schemas: 'JSON schemas',
  events: 'Recorded events',
  recipes: 'Recipes',
  conventions: 'Conventions',
}

const inLines = (words) =>
  words.reduce(
    (lines, word) => {
      const last = lines.at(-1)
      if (last && last.length + word.length > 98) lines.push(word)
      else lines[lines.length - 1] = last ? `${last} ${word}` : word
      return lines
    },
    [''],
  )

/** The page of the classes, with the names of everything that the code gives one. */
export function stabilityDocument(text, stability, options) {
  const capital = (word) => `${word[0].toUpperCase()}${word.slice(1)}`
  const list = (title, names) => [`**${title}:**`, '', '```text', ...inLines(names), '```', '']
  return within(
    text,
    'classes',
    Object.entries(KINDS).flatMap(([kind, title]) => [
      `### ${title}`,
      '',
      ...Object.entries(stability[kind]).flatMap(([name, things]) => list(capital(name), things)),
      ...(kind === 'commands'
        ? Object.entries(options).flatMap(([form, own]) =>
            list(
              `Experimental in \`${form}\``,
              own.map((option) => `--${option}`),
            ),
          )
        : []),
    ]),
  )
}

/** What has no class, has two, or has one and does not exist. `there` has the names of each kind. */
export function stabilityProblems(stability, there) {
  return Object.keys(KINDS).flatMap((kind) => {
    const given = Object.values(stability[kind]).flat()
    return [
      ...there[kind]
        .filter((name) => given.filter((one) => one === name).length !== 1)
        .map((name) => `${kind}: ${name} needs one class in src/contracts/stability.ts.`),
      ...given
        .filter((name) => !there[kind].includes(name))
        .map((name) => `${kind}: ${name} has a class and does not exist.`),
    ]
  })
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

/** The pages of the host that are ours and are not a file. */
const NOT_FILES = /^(?:\/issues(?:\/\d+|\/new\/choose)?|\/security\/policy)?\/?$/

/**
 * The addresses of a form or of the text for a pull request that lead nowhere. GitHub shows them outside of
 * the repository, so a relative one is broken too, and a complete one of ours is looked for here.
 */
export function formLinks(root, file, text) {
  const relatives = [...text.matchAll(/\]\(\s*<?(?![a-z][a-z0-9+.-]*:|\/\/)([^)>\s]+)/gi)]
  const ours = [...text.matchAll(/https:\/\/github\.com\/[^\s)>\]"'`]+/g)]
    .map(([address]) => address.replace(/[.,;:]+$/, ''))
    .filter((address) => address === SITE || address.startsWith(`${SITE}/`))
  return [
    ...relatives.map(([, address]) => `${file}: ${address}`),
    ...ours
      .filter((address) => {
        const path = address.slice(SITE.length)
        const inFile = /^\/(?:blob|tree)\/main\/(.+)$/.exec(path)?.[1]
        return inFile
          ? brokenLinks(root, 'README.md', `[a](${inFile})`).length > 0
          : !NOT_FILES.test(path)
      })
      .map((address) => `${file}: ${address}`),
  ]
}

/** What GitHub shows to whoever opens an issue or a pull request, and the notes beside it. */
function forms(root) {
  if (!existsSync(join(root, '.github'))) return []
  return readdirSync(join(root, '.github'), { recursive: true })
    .filter((file) => /\.(?:ya?ml|md)$/.test(file))
    .map((file) => join('.github', file))
    .sort()
}

/** What has links to the pages, and the pages. */
function documents(root) {
  return [
    ...[
      'README.md',
      'CHANGELOG.md',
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
        const [, key, mark] = /^ `([a-z][a-z-]*)`( \(\*experimental\*\))? $/.exec(first) ?? []
        const own = { path, key, takes, experimental: Boolean(mark) }
        return key && who ? [{ ...own, value: value.trim(), who: who.trim() }] : []
      }),
    )
}

/** What the pages say about the settings, against the code that has them. */
export function settingProblems(root, settings) {
  const rows = settingRows(root)
  const missing = Object.keys(settings)
    .filter((key) => rows.filter((row) => row.key === key).length !== 1)
    .map((key) => `The setting ${key} needs one row in one page of docs/reference/settings/.`)
  const wrong = rows.flatMap(({ path, key, takes, value, who, experimental }) => {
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
      ...(experimental === (setting.class === 'experimental')
        ? []
        : [`${path} has to say (*experimental*) beside a setting only when it is: ${key}.`]),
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

const SKILL = ['Three ways to ask', 'What it asks you', 'What it leaves', 'What it never does']

/** The skills without a page or without one of its parts, and those that no client can call from it. */
export function skillProblems(root, skills) {
  const list = read(root, SKILLS)
  return Object.entries(skills).flatMap(([name, typed]) => {
    const path = `docs/reference/skills/${name}.md`
    if (!existsSync(join(root, path))) return [`${name} has no page: write ${path}.`]
    const text = read(root, path)
    const titles = [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)
    return [
      ...(list.includes(`(skills/${name}.md)`) ? [] : [`${SKILLS} does not lead to ${path}.`]),
      ...SKILL.filter((part) => !titles.includes(part)).map(
        (part) => `${path} has no part “${part}”.`,
      ),
      ...typed
        .filter((command) => ![list, text].every((page) => page.includes(`\`${command}`)))
        .map((command) => `${path} or ${SKILLS} does not say that ${name} is ${command}.`),
    ]
  })
}

export function documentationProblems(root, commands, moments) {
  const problems = []
  const generated = commandPages(root, commands, moments)
  for (const [path, text] of generated) {
    const found = existsSync(join(root, path)) ? read(root, path) : null
    if (found !== pageDocument(root, path, text))
      problems.push(`${path} is stale; run npm run docs.`)
    else if (path !== COMMANDS) problems.push(...commandPageProblems(path, text))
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
    ...forms(root).flatMap((file) => formLinks(root, file, read(root, file))),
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
  const { DESCRIBED, EXPERIMENTAL_OPTIONS, MOMENTS, STABILITY: classes } = await fromCode(root)
  mkdirSync(join(root, 'docs/reference/commands'), { recursive: true })
  for (const [path, text] of commandPages(root, DESCRIBED, MOMENTS))
    writeFileSync(join(root, path), text)
  writeFileSync(join(root, INTERFACES), interfaces)
  writeFileSync(
    join(root, STABILITY),
    stabilityDocument(read(root, STABILITY), classes, EXPERIMENTAL_OPTIONS),
  )
  for (const path of documentPages(root))
    writeFileSync(join(root, path), pageDocument(root, path, read(root, path)))
}
