// The notes of each version, which a person reads before they update (#784). The number of the version is in
// three files, and this is where they are compared.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The parts of a version, in their order. What a person has to do something about goes first. */
const PARTS = ['What breaks', 'New', 'Corrected', 'Experimental']
/** How each thing that breaks says the way to go on. */
const WAY_ON = '**What to do:**'
const WAITING = 'not published yet'

const numbers = (version) => version.split('.').map(Number)
const later = (a, b) => {
  const [left, right] = [numbers(a), numbers(b)]
  const at = left.findIndex((part, index) => part !== right[index])
  return at >= 0 && left[at] > right[at]
}

/** What follows each title of one level: the title and its lines. */
function split(text, mark) {
  const found = []
  for (const line of text.split('\n')) {
    if (line.startsWith(mark)) found.push({ title: line.slice(mark.length).trim(), lines: [] })
    else found.at(-1)?.lines.push(line)
  }
  return found.map(({ title, lines }) => ({ title, text: lines.join('\n').trim() }))
}

/** Each item of a list with the lines that go on with it. */
const itemsOf = (text) => text.split(/\n(?=- )/).filter((item) => item.startsWith('- '))

/** What one version has wrong. `newest` can still be waiting to be published. */
function versionProblems({ title, text }, newest) {
  const [, version, date] = /^(\d+\.\d+\.\d+) \((.+)\)$/.exec(title) ?? []
  if (!version)
    return [
      `CHANGELOG.md: “${title}” has to be a version and its date, such as 0.2.0 (2027-03-01).`,
    ]
  const parts = split(text, '### ')
  const places = parts.map(({ title: part }) => PARTS.indexOf(part))
  const where = `CHANGELOG.md, ${version}`
  return [
    ...(/^\d{4}-\d\d-\d\d$/.test(date) || (newest && date === WAITING)
      ? []
      : [`${where}: “${date}” is not a date.`]),
    ...(parts.length ? [] : [`${where}: it says nothing. Write what changes for a person.`]),
    ...(places.every((place, index) => place > (places[index - 1] ?? -1))
      ? []
      : [`${where}: its parts are ${PARTS.join(', ')}, in this order.`]),
    ...parts.flatMap(({ title: part, text: said }) => {
      const items = itemsOf(said)
      if (!items.length) return [`${where}: “${part}” has no list.`]
      return part === PARTS[0]
        ? items
            .filter((item) => !item.includes(WAY_ON))
            .map((item) => `${where}: say “${WAY_ON}” in: ${item.slice(2, 80)}`)
        : []
    }),
  ]
}

/** What is wrong with the notes, or with the number that they and the package have. */
export function changelogProblems({ changelog, manifest, lock }) {
  const versions = split(changelog, '## ')
  const names = versions.map(({ title }) => title.split(' ')[0])
  // A candidate is tried with the part of the version that it is for.
  const own = manifest.version.split('-')[0]
  return [
    ...(names[0] === own
      ? []
      : [
          `package.json is ${own}, and the newest part of CHANGELOG.md is ${names[0] ?? 'missing'}.`,
        ]),
    ...[lock.version, lock.packages?.['']?.version]
      .filter(
        (version, index, all) => version !== manifest.version && all.indexOf(version) === index,
      )
      .map(
        (version) =>
          `package.json is ${manifest.version}, and package-lock.json is ${version}. Run npm install.`,
      ),
    ...names
      .slice(1)
      .filter((name, index) => !later(names[index], name))
      .map((name) => `CHANGELOG.md: ${name} is not before the version above it.`),
    ...versions.flatMap((version, index) => versionProblems(version, index === 0)),
  ]
}

/** What the notes say of a version, and its day when it has one. */
export function notesOf(changelog, version) {
  const [name] = version.split('-')
  const found = split(changelog, '## ').find(({ title }) => title.split(' ')[0] === name)
  if (!found) return null
  const [date] = /\d{4}-\d\d-\d\d/.exec(found.title) ?? []
  return { text: found.text, ...(date ? { date } : {}) }
}

/** The same for the files of a repository. */
export function changelogProblemsIn(root) {
  const json = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'))
  return changelogProblems({
    changelog: readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
    manifest: json('package.json'),
    lock: json('package-lock.json'),
  })
}
