// The files where a team or a person writes a question of their own, for a review (#522), a research
// (#526) or a plan (#527). All are read the same way, so what somebody learned for one works in another.
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { repositoryEntries, repositoryFile } from '../rules/files.js'
import { fileAt, filesAt } from '../shared/commit-files.js'
import { didYouMean } from '../shared/suggest.js'
import { anglesRoot } from '../state/location.js'

export type Kind = 'review' | 'research' | 'plan'

/** Where the questions of a kind are, in a repository and in the settings of a person. */
export const angleFolder = (kind: Kind) => `.wholeloop/angles/${kind}`

/** The name is also the name of a file and an argument of a command, so nothing else fits in it. */
export const ANGLE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** A question travels as one argument of a program, and Linux limits how long one can be. */
export const MAX_CHARACTERS = 20_000

/** What every angle has in its file, whatever it is for. */
export interface Written {
  name: string
  about: string
  question: string
  client?: string
  model?: string
}

/** The fields before the text of a file that somebody wrote, or why they cannot be read. Pure. */
export function readFields(
  text: string,
  fields: readonly string[],
  starts: string,
): { values: ReadonlyMap<string, string>; body: string } | { problem: string } {
  const [, header, body = ''] =
    /^---\n([\s\S]*?)\n?---(?:\n|$)([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n')) ?? []
  if (header === undefined)
    return { problem: `it has to start with ${starts}, between two lines of ---` }
  const values = new Map<string, string>()
  for (const line of header.split('\n').filter((line) => line.trim())) {
    const [, key, value = ''] = /^([\w-]+):\s*(.*)$/.exec(line) ?? []
    if (!key) return { problem: `"${line.trim()}" is not a field and its value` }
    if (!fields.includes(key))
      return {
        problem:
          `it has an unknown field, ${key}. ${didYouMean(key, fields) ?? `The fields are ${fields.join(', ')}.`}`.replace(
            /\.$/,
            '',
          ),
      }
    if (values.has(key)) return { problem: `it has ${key} twice` }
    values.set(key, value.trim().replace(/^(["'])(.*)\1$/, '$2'))
  }
  return { values, body: body.trim() }
}

/** The fields and the question of a file, or why it cannot be used. Pure. */
export function parseWritten(
  text: string,
  fields: readonly string[],
): { written: Written; values: ReadonlyMap<string, string> } | { problem: string } {
  const read = readFields(text, fields, 'its name and what it is about')
  if ('problem' in read) return read
  const { values, body: question } = read
  const name = values.get('name')
  if (!name) return { problem: 'it has no name' }
  if (!ANGLE_NAME.test(name))
    return { problem: `its name, ${name}, needs lowercase words joined by hyphens` }
  const about = values.get('about')
  if (!about) return { problem: 'it has no about, the line that says what it looks at' }
  if (!question) return { problem: 'it has no question after its fields' }
  if (question.length > MAX_CHARACTERS)
    return { problem: `its question is longer than ${MAX_CHARACTERS} characters` }
  const [client, model] = [values.get('client'), values.get('model')]
  return {
    written: { name, about, question, ...(client ? { client } : {}), ...(model ? { model } : {}) },
    values,
  }
}

interface AngleFile {
  file: string
  text: string | null
}
const markdown = (names: readonly string[]) => names.filter((name) => name.endsWith('.md')).sort()

function shared(kind: Kind, root: string, base?: string): AngleFile[] {
  const folder = angleFolder(kind)
  if (!base)
    return markdown(repositoryEntries(root, folder)).map((name) => {
      const file = `${folder}/${name}`
      return { file, text: repositoryFile(root, file) }
    })
  const listed = filesAt(root, base, folder).filter((file) => posix.dirname(file) === folder)
  return markdown(listed).map((file) => ({ file, text: fileAt(root, base, file) }))
}

function personal(kind: Kind, env: NodeJS.ProcessEnv): AngleFile[] {
  const folder = join(anglesRoot(env), kind)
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

export interface Broken {
  /** What a setting may call it: the name it declares and the one of its file. */
  names: string[]
  source: 'repository' | 'user'
  file: string
  problem: string
}
export type From = { source: 'repository' | 'user'; file: string }

/** Every angle that somebody wrote, by name, with the repository before the person. */
export function writtenAngles<T extends { name: string }>(
  kind: Kind,
  parse: (text: string) => T | { problem: string },
  { root, env, base }: { root: string | null; env: NodeJS.ProcessEnv; base?: string },
): { angles: Map<string, T & From>; broken: Broken[] } {
  const angles = new Map<string, T & From>()
  const broken: Broken[] = []
  const add = (source: From['source'], files: readonly AngleFile[]) => {
    const here = new Map<string, string>()
    for (const { file, text } of files) {
      const parsed = text === null ? { problem: 'it cannot be read' } : parse(text)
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
  if (root) add('repository', shared(kind, root, base))
  add('user', personal(kind, env))
  return { angles, broken }
}

/** Why a file with a question cannot be used. */
export const brokenLine = ({ file, problem }: Pick<Broken, 'file' | 'problem'>) =>
  `The angle in ${file} cannot be used: ${problem}.`
