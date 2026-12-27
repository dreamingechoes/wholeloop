// The guides that say how to do the work of a step well: the ones that come with wl, and those that a
// repository or a person wrote, which add to another one or take its place (#583).
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ANGLE_NAME, MAX_CHARACTERS, readFields } from '../angles/files.js'
import { repositoryEntries, repositoryFile } from '../rules/files.js'
import { fileAt, filesAt } from '../shared/commit-files.js'
import { guidesRoot } from '../state/location.js'

declare const __WL_GUIDES__: Record<string, Partial<Record<GuideStep, string>>>

const STEPS = ['plan', 'build', 'frame', 'discover'] as const
/** With the turn that writes reserved checks (#684), which the published steps do not have. */
export const GUIDE_STEPS = [...STEPS, 'reserve'] as const

/**
 * Whether a person can write a guide for this step. The one about reserved checks is not theirs to
 * change.
 */
export const isStep = (step: GuideStep): step is (typeof STEPS)[number] => step !== 'reserve'
export type GuideStep = (typeof GUIDE_STEPS)[number]
type GuideSource = 'built-in' | 'repository' | 'user'
export const STANDARD = 'standard'
export const GUIDES_FOLDER = '.wholeloop/guides'

interface Page {
  file: string
  about: string
  extends?: string
  text: string
}
interface Broken {
  file: string
  problem: string
}
export interface OwnGuide {
  name: string
  source: Exclude<GuideSource, 'built-in'>
  /** Where it is, as a person would open it. */
  folder: string
  pages: Partial<Record<GuideStep, Page>>
  /** What is wrong with it. One without a step makes every step of the guide unusable. */
  broken: (Broken & { step?: GuideStep })[]
}
export interface Guides {
  repository: ReadonlyMap<string, OwnGuide>
  user: ReadonlyMap<string, OwnGuide>
}

export const BUILT_IN: Readonly<Record<string, Partial<Record<GuideStep, string>>>> = __WL_GUIDES__

const stepOf = (file: string): GuideStep | undefined =>
  GUIDE_STEPS.find((step) => file === `${step}.md`)

/** One file of a guide, or why it cannot be used. Pure. */
export function parsePage(text: string | null): Omit<Page, 'file'> | { problem: string } {
  if (text === null) return { problem: 'it cannot be read' }
  const read = readFields(text, ['about', 'extends'], 'what it is about')
  if ('problem' in read) return read
  const { values, body } = read
  const about = values.get('about')
  if (!about) return { problem: 'it has no about, the line that says what it is for' }
  if (values.has('extends') && !values.get('extends'))
    return { problem: 'its extends names no guide' }
  if (!body) return { problem: 'it has no text after its fields' }
  if (body.length > MAX_CHARACTERS)
    return { problem: `its text is longer than ${MAX_CHARACTERS} characters` }
  const base = values.get('extends')
  return { about, text: body, ...(base ? { extends: base } : {}) }
}

/** What each folder holds, by the name of the guide. */
type Folders = Map<string, { file: string; name: string; text: string | null }[]>

function ownGuides(
  source: OwnGuide['source'],
  folder: string,
  found: Folders,
): Map<string, OwnGuide> {
  return new Map(
    [...found].map(([name, files]) => {
      const guide: OwnGuide = { name, source, folder: join(folder, name), pages: {}, broken: [] }
      if (!ANGLE_NAME.test(name))
        guide.broken.push({
          file: guide.folder,
          problem: 'its name needs lowercase words joined by hyphens',
        })
      else if (Object.hasOwn(BUILT_IN, name))
        guide.broken.push({
          file: guide.folder,
          problem: `${name} comes with wl, so it needs another name`,
        })
      if (!files.length) guide.broken.push({ file: guide.folder, problem: 'it has no file' })
      for (const { file, name: base, text } of files) {
        const step = stepOf(base)
        if (!step) {
          guide.broken.push({
            file,
            problem: `${base} is not the file of a step. They are ${GUIDE_STEPS.map((step) => `${step}.md`).join(', ')}`,
          })
          continue
        }
        const page = parsePage(text)
        if ('problem' in page) guide.broken.push({ step, file, problem: page.problem })
        else guide.pages[step] = { ...page, file }
      }
      return [name, guide]
    }),
  )
}

const hidden = (name: string) => name.startsWith('.')

function shared(root: string, base?: string): Folders {
  const found: Folders = new Map()
  if (base) {
    for (const file of filesAt(root, base, GUIDES_FOLDER)) {
      const [name = '', ...rest] = file.slice(GUIDES_FOLDER.length + 1).split('/')
      // A file next to the folders, such as a README, belongs to no guide.
      if (!rest.length || rest.some(hidden) || hidden(name)) continue
      const text = fileAt(root, base, file)
      found.set(name, [...(found.get(name) ?? []), { file, name: rest.join('/'), text }])
    }
    return found
  }
  for (const name of repositoryEntries(root, GUIDES_FOLDER).filter((name) => !hidden(name))) {
    const folder = `${GUIDES_FOLDER}/${name}`
    if (!isFolder(join(root, folder))) continue
    found.set(
      name,
      repositoryEntries(root, folder)
        .filter((file) => !hidden(file))
        .map((file) => ({
          ...{ file: `${folder}/${file}`, name: file },
          text: repositoryFile(root, `${folder}/${file}`),
        })),
    )
  }
  return found
}

// A link counts, so that one that leads out of the repository is told and not left out in silence.
const isFolder = (path: string) => {
  const entry = lstatSync(path, { throwIfNoEntry: false })
  return Boolean(entry && !entry.isFile())
}

function personal(env: NodeJS.ProcessEnv): Folders {
  const root = guidesRoot(env)
  const found: Folders = new Map()
  if (!existsSync(root)) return found
  const names = (folder: string) => {
    try {
      return readdirSync(folder)
        .filter((name) => !hidden(name))
        .sort()
    } catch {
      return []
    }
  }
  for (const name of names(root)) {
    const folder = join(root, name)
    if (!isFolder(folder)) continue
    found.set(
      name,
      names(folder).map((base) => {
        const file = join(folder, base)
        try {
          return { file, name: base, text: readFileSync(file, 'utf8') }
        } catch {
          return { file, name: base, text: null }
        }
      }),
    )
  }
  return found
}

/** Every guide that somebody wrote. With a base, those of the repository are the ones it had then. */
export const readGuides = (root: string | null, env: NodeJS.ProcessEnv, base?: string): Guides => ({
  repository: root ? ownGuides('repository', GUIDES_FOLDER, shared(root, base)) : new Map(),
  user: ownGuides('user', guidesRoot(env), personal(env)),
})

/** The one that a name stands for. A repository goes before the person, as in every setting. */
export const guideNamed = ({ repository, user }: Guides, name: string): OwnGuide | undefined =>
  repository.get(name) ?? user.get(name)

/** Why a file with a guide cannot be used. */
export const brokenGuide = ({ file, problem }: Broken) =>
  `The guide in ${file} cannot be used: ${problem}.`

export interface StepGuide {
  name: string
  source: GuideSource
  file?: string
  text: string
}
type Composed = StepGuide | Broken

function builtIn(name: string, step: GuideStep): StepGuide {
  const text = BUILT_IN[name]?.[step]
  return text === undefined
    ? { name: STANDARD, source: 'built-in', text: (BUILT_IN[STANDARD]?.[step] ?? '').trimEnd() }
    : { name, source: 'built-in', text: text.trimEnd() }
}

/** What a step reads with one guide that somebody wrote, after the ones that it extends. */
function compose(
  guides: Guides,
  own: OwnGuide,
  step: GuideStep,
  before: readonly OwnGuide[] = [],
): Composed {
  const broken = own.broken.find((one) => !one.step || one.step === step)
  if (broken) return broken
  const page = own.pages[step]
  // A guide says only what it changes, so the other steps stay as they come.
  if (!page) return builtIn(STANDARD, step)
  const mine = { name: own.name, source: own.source, file: page.file }
  if (!page.extends) return { ...mine, text: page.text }
  const refused = (problem: string) => ({ file: page.file, problem })
  const next =
    // What only one person has would leave the others of the repository without the step.
    own.source === 'repository'
      ? guides.repository.get(page.extends)
      : guideNamed(guides, page.extends)
  if (!next && !Object.hasOwn(BUILT_IN, page.extends))
    return refused(
      `it extends ${page.extends}, ${guides.user.has(page.extends) ? 'which only you have' : 'and there is no guide with that name'}`,
    )
  if (next && [...before, own].includes(next)) return refused('it extends itself')
  const base = next ? compose(guides, next, step, [...before, own]) : builtIn(page.extends, step)
  return 'problem' in base ? base : { ...mine, text: `${base.text}\n\n${page.text}` }
}

/** The whole text that a step reads with a guide, or why it cannot be used. */
export function guideFor(
  guides: Guides,
  name: string,
  step: GuideStep,
): StepGuide | { problem: string } {
  const own = guideNamed(guides, name)
  if (!own)
    return Object.hasOwn(BUILT_IN, name)
      ? builtIn(name, step)
      : { problem: `There is no guide named ${name}.` }
  const composed = compose(guides, own, step)
  return 'problem' in composed ? { problem: brokenGuide(composed) } : composed
}

/** What is wrong with the guides, chosen or not, each with its file. */
export function brokenGuides(guides: Guides): Broken[] {
  const found = [...guides.repository.values(), ...guides.user.values()].flatMap((guide) => [
    ...guide.broken,
    // A page can be well written and still extend one that is not there.
    ...GUIDE_STEPS.flatMap((step) => {
      const composed = compose(guides, guide, step)
      return 'problem' in composed ? [composed] : []
    }),
  ])
  return [
    ...new Map(
      found.map(({ file, problem }) => [`${file}\0${problem}`, { file, problem }]),
    ).values(),
  ]
}
