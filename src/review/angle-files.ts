// The questions that a team or a person writes for themselves (#522). An angle is only text: what its
// reviewer may do comes from wl, so a file can neither widen it nor approve anything.
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { didYouMean } from '../cli/suggest.js'
import { repositoryEntries, repositoryFile } from '../rules/files.js'
import { git } from '../shared/git.js'
import { anglesRoot } from '../state/location.js'
import { ANGLE_NAMES, type Angle, angleNamed, MAX_MINIMUM } from './angles.js'

export const ANGLE_FOLDER = '.wholeloop/angles/review'
const FIELDS = ['name', 'about', 'when', 'client', 'model', 'minimum'] as const
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** A question travels as one argument of a program, and Linux limits how long one can be. */
const MAX_CHARACTERS = 20_000

export interface BrokenAngle {
  /** What a setting may call it: the name it declares and the one of its file. */
  names: string[]
  source: Angle['source']
  file: string
  problem: string
}
export interface AngleFiles {
  /** By name, with the repository before the person and the person before the built-in ones. */
  angles: Map<string, Angle>
  broken: BrokenAngle[]
}

/** An angle as its file has it, or why it cannot be used. Pure. */
export function parseAngle(text: string): Omit<Angle, 'source' | 'file'> | { problem: string } {
  const [, header, body = ''] =
    /^---\n([\s\S]*?)\n?---(?:\n|$)([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n')) ?? []
  if (header === undefined)
    return {
      problem: 'it has to start with its name and what it is about, between two lines of ---',
    }
  const values = new Map<string, string>()
  for (const line of header.split('\n').filter((line) => line.trim())) {
    const [, key, value = ''] = /^([\w-]+):\s*(.*)$/.exec(line) ?? []
    if (!key) return { problem: `"${line.trim()}" is not a field and its value` }
    if (!(FIELDS as readonly string[]).includes(key))
      return {
        problem:
          `it has an unknown field, ${key}. ${didYouMean(key, FIELDS) ?? `The fields are ${FIELDS.join(', ')}.`}`.replace(
            /\.$/,
            '',
          ),
      }
    if (values.has(key)) return { problem: `it has ${key} twice` }
    values.set(key, value.trim().replace(/^(["'])(.*)\1$/, '$2'))
  }
  const name = values.get('name')
  if (!name) return { problem: 'it has no name' }
  if (!NAME.test(name))
    return { problem: `its name, ${name}, needs lowercase words joined by hyphens` }
  const about = values.get('about')
  if (!about) return { problem: 'it has no about, the line that says what it looks at' }
  const question = body.trim()
  if (!question) return { problem: 'it has no question after its fields' }
  if (question.length > MAX_CHARACTERS)
    return { problem: `its question is longer than ${MAX_CHARACTERS} characters` }
  const when = values
    .get('when')
    ?.split(',')
    .map((pattern) => pattern.trim())
    .filter(Boolean)
  if (values.has('when') && !when?.length) return { problem: 'its when names no files' }
  const [client, model] = [values.get('client'), values.get('model')]
  const minimum = Number(values.get('minimum'))
  if (values.has('minimum') && (!Number.isInteger(minimum) || minimum < 1 || minimum > MAX_MINIMUM))
    return { problem: `its minimum is not a whole number from 1 to ${MAX_MINIMUM}` }
  return {
    name,
    about,
    question,
    ...(when ? { when } : {}),
    ...(client ? { client } : {}),
    ...(model ? { model } : {}),
    ...(values.has('minimum') ? { minimum } : {}),
  }
}

interface AngleFile {
  file: string
  text: string | null
}
const markdown = (names: readonly string[]) => names.filter((name) => name.endsWith('.md')).sort()

function shared(root: string, base?: string): AngleFile[] {
  if (!base)
    return markdown(repositoryEntries(root, ANGLE_FOLDER)).map((name) => {
      const file = `${ANGLE_FOLDER}/${name}`
      return { file, text: repositoryFile(root, file) }
    })
  const listed = git(root, ['ls-tree', '-z', '--name-only', base, '--', `${ANGLE_FOLDER}/`])
  return markdown(listed.split('\0')).map((file) => ({
    file,
    text: git(root, ['show', `${base}:${file}`]),
  }))
}

function personal(env: NodeJS.ProcessEnv): AngleFile[] {
  const folder = join(anglesRoot(env), 'review')
  let names: string[] = []
  try {
    names = markdown(readdirSync(folder))
  } catch {
    // Most people have none.
  }
  return names.map((name) => {
    const file = join(folder, name)
    try {
      return { file, text: readFileSync(file, 'utf8') }
    } catch {
      return { file, text: null }
    }
  })
}

/**
 * Every angle there is. A review gives the base of its change, so that a change can not soften the
 * question that is about to judge it.
 */
export function angleFiles(root: string | null, env: NodeJS.ProcessEnv, base?: string): AngleFiles {
  const angles = new Map<string, Angle>()
  const broken: BrokenAngle[] = []
  const add = (source: 'repository' | 'user', files: readonly AngleFile[]) => {
    const here = new Map<string, string>()
    for (const { file, text } of files) {
      const parsed = text === null ? { problem: 'it cannot be read' } : parseAngle(text)
      const stem = posix.basename(file.replaceAll('\\', '/'), '.md')
      if ('problem' in parsed) {
        const declared = /^name:\s*(\S+)/m.exec(text ?? '')?.[1]
        broken.push({
          names: [...new Set([stem, ...(declared ? [declared] : [])])],
          ...{ source, file, problem: parsed.problem },
        })
        continue
      }
      const first = here.get(parsed.name)
      if (first) {
        broken.push({
          names: [parsed.name],
          ...{ source, file, problem: `${first} is already named ${parsed.name}` },
        })
        continue
      }
      here.set(parsed.name, file)
      if (!angles.has(parsed.name)) angles.set(parsed.name, { ...parsed, source, file })
    }
  }
  if (root) add('repository', shared(root, base))
  add('user', personal(env))
  for (const name of ANGLE_NAMES) {
    const own = angleNamed(name)
    if (own && !angles.has(name)) angles.set(name, own)
  }
  return { angles, broken }
}

export const brokenLine = ({ file, problem }: BrokenAngle) =>
  `The angle in ${file} cannot be used: ${problem}.`

/** Why a name cannot be used as an angle, or nothing when it can. */
export function angleProblem({ angles, broken }: AngleFiles, name: string): string | undefined {
  // A broken file would otherwise fall back to the angle it was written to replace.
  const own = broken.find(({ names }) => names.includes(name))
  if (own) return brokenLine(own)
  if (angles.has(name)) return undefined
  const names = [...angles.keys()]
  return `There is no angle named ${name || '""'}. ${didYouMean(name, names) ?? `The angles are ${names.join(', ')}.`}`
}

/** Whether a change touches what an angle looks at. Without when, it looks at everything. */
export const touches = ({ when }: Angle, paths: readonly string[]) =>
  !when || paths.some((path) => when.some((pattern) => posix.matchesGlob(path, pattern)))

/** An angle as a file has it, ready to save and edit. */
export const angleText = ({ name, about, when, client, model, minimum, question }: Angle) =>
  [
    '---',
    `name: ${name}`,
    `about: ${about}`,
    ...(when ? [`when: ${when.join(', ')}`] : []),
    ...(client ? [`client: ${client}`] : []),
    ...(model ? [`model: ${model}`] : []),
    ...(minimum ? [`minimum: ${minimum}`] : []),
    '---',
    question,
  ].join('\n')
