// What each version keeps is only what it writes otherwise than the one before, and each text once. Keeping
// everything for each of them would add thousands of lines that say the same (#785).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** The text of each file of the invented person, by its path. */
export type Texts = ReadonlyMap<string, string>

/** What a version says about the files that it does not keep. */
interface Same {
  /** The version that has everything that is not here. */
  from?: string
  /** The files of that one that this one does not write. */
  without?: string[]
  /** The files that have the same text as another one. */
  copies?: Record<string, string>
}

const KEPT = resolve('test', 'stores')
const INDEX = 'same.json'
/** In place of the number of the version, which would make every version another one. */
const NUMBER = '{{version}}'

/** The paths of the files below a folder, in the same order on every computer. */
export function filesOf(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()
}

const parts = (version: string) => version.split('.').map(Number)
const inOrder = (a: string, b: string) => {
  const [one, other] = [parts(a), parts(b)]
  return one.map((part, index) => part - (other[index] ?? 0)).find(Boolean) ?? 0
}

/** The versions that wrote something otherwise than the one before, from the first one. */
export const keptVersions = (kept = KEPT): string[] =>
  readdirSync(kept)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort(inOrder)

/** The last one before this version whose records say how they were until now. */
export const versionBefore = (version: string, kept = KEPT): string | undefined =>
  keptVersions(kept)
    .filter((one) => inOrder(one, version) < 0)
    .at(-1)

function textsOf(version: string, kept: string): Map<string, string> {
  const folder = join(kept, version)
  const {
    from,
    without = [],
    copies = {},
  } = JSON.parse(readFileSync(join(folder, INDEX), 'utf8')) as Same
  const texts = from ? textsOf(from, kept) : new Map<string, string>()
  for (const name of without) texts.delete(name)
  for (const name of filesOf(folder))
    if (name !== INDEX) texts.set(name, readFileSync(join(folder, name), 'utf8'))
  for (const [name, other] of Object.entries(copies)) texts.set(name, texts.get(other) ?? '')
  return texts
}

/** Everything that a version wrote, with what it has from the ones before. */
export function readKept(version: string, kept = KEPT): Texts {
  return new Map(
    [...textsOf(version, kept)].map(([name, text]) => [name, text.replaceAll(NUMBER, version)]),
  )
}

/** Keep what a version wrote otherwise than the one before. It gives back how many files that is. */
export function writeKept(target: string, version: string, all: Texts, kept = KEPT): number {
  if (existsSync(target)) throw new Error(`${target} already exists.`)
  const from = versionBefore(version, kept)
  const before = from ? textsOf(from, kept) : new Map<string, string>()
  const texts = new Map(
    [...all]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, text]) => [name, text.replaceAll(version, NUMBER)]),
  )
  const without = [...before.keys()].filter((name) => !texts.has(name)).sort()
  // A text that is somewhere already is named and not written again.
  const places = new Map<string, string>()
  for (const [name, text] of texts) if (before.get(name) === text) places.set(text, name)
  const copies: Record<string, string> = {}
  const own: [string, string][] = []
  for (const [name, text] of texts) {
    if (before.get(name) === text) continue
    const other = places.get(text)
    if (other) copies[name] = other
    else {
      places.set(text, name)
      own.push([name, text])
    }
  }
  const changed = own.length + Object.keys(copies).length + without.length
  if (!changed) return 0
  for (const [name, text] of own) {
    mkdirSync(dirname(join(target, name)), { recursive: true })
    writeFileSync(join(target, name), text)
  }
  const same: Same = {
    ...(from ? { from } : {}),
    ...(without.length ? { without } : {}),
    ...(Object.keys(copies).length ? { copies } : {}),
  }
  writeFileSync(join(target, INDEX), `${JSON.stringify(same, null, 2)}\n`)
  return changed
}
