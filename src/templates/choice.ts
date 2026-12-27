// Which template a spec, a PRD or a pull request follows, and what is wrong with it (#468). The
// repository decides first, then the person, and the built-in shape is what nobody chose.
import { readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import {
  type Config,
  type ConfigTarget,
  readProjectConfig,
  readSharedConfig,
} from '../check/config.js'
import { SETTINGS } from '../check/settings.js'
import { dependencyPath, inside, repositoryFile } from '../rules/files.js'
import { templates } from '../rules/inventory.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git, mainRoot } from '../shared/git.js'
import { realPath, storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import { DOCUMENTS, type Document, templateProblem } from './sections.js'

export type TemplateSource = 'shared' | 'project' | 'user' | 'repository' | 'built-in'

export const TEMPLATE_SETTINGS = {
  spec: 'spec-template',
  prd: 'prd-template',
  'pull-request': 'pr-template',
  issue: 'issue-template',
  signal: 'signal-template',
} as const satisfies Record<Document, keyof typeof SETTINGS>
const BUILT_IN = 'built-in'

/** The document that a setting is about, or undefined for any other setting. */
export const templateDocument = (key: string): Document | undefined =>
  DOCUMENTS.find((document) => TEMPLATE_SETTINGS[document] === key)

interface TemplateChoice {
  source: TemplateSource
  /** The file as its setting or the repository names it; absent for the built-in shape. */
  file?: string
  /** Null for the built-in shape, and for a file that cannot be used. */
  text: string | null
  problem?: string
}

/** What one layer of settings chose. A layer that cannot be read is reported by wl check. */
function chosen(read: () => Config | null, document: Document): string | undefined {
  try {
    const key = TEMPLATE_SETTINGS[document]
    const value = read()?.[key]
    return typeof value === 'string' && value && value !== 'detect' ? value : undefined
  } catch {
    return undefined
  }
}

const normalized = (text: string) => text.replace(/\r\n/g, '\n')

function readTemplate(root: string, source: TemplateSource, file: string): string | null {
  // A team's file has to be in every clone, so nothing outside the repository can stand in for it.
  if (source === 'shared') return repositoryFile(root, file)
  try {
    // The person's own setting follows them to every checkout, so it names the main one's file.
    return readFileSync(resolve(mainRoot(root) ?? root, file), 'utf8')
  } catch {
    return null
  }
}

function readChoice(root: string, source: TemplateSource, file: string, document: Document) {
  if (file === BUILT_IN) return { source, text: null }
  const read = readTemplate(root, source, file)
  if (read === null) return { source, file, text: null, problem: 'it is missing or cannot be read' }
  const text = normalized(read)
  const problem = templateProblem(document, text)
  return problem ? { source, file, text: null, problem } : { source, file, text }
}

/** The template a document follows here, whether or not it can be used. */
export function templateFor(
  root: string,
  env: NodeJS.ProcessEnv,
  document: Document,
): TemplateChoice {
  const shared = chosen(() => readSharedConfig(root), document)
  if (shared) return readChoice(root, 'shared', shared, document)
  // The place the code host reads is a rule of the repository, so a personal choice never wins.
  const found = document === 'pull-request' ? templates(root)[0]?.file : undefined
  if (found) return { source: 'repository', file: found, text: repositoryFile(root, found) }
  const project = chosen(() => readProjectConfig(root), document)
  if (project) return readChoice(root, 'project', project, document)
  const user = chosen(() => readUserConfig(storeRoot(env)), document)
  if (user) return readChoice(root, 'user', user, document)
  return { source: 'built-in', text: null }
}

const change = (document: Document) =>
  `correct the file, or choose another with wl config set ${TEMPLATE_SETTINGS[document]} <path>. The value built-in goes back to the built-in one.`

/** Why a template cannot be used. */
export const templateProblemLine = (document: Document, { file, problem }: TemplateChoice) =>
  `The ${document === 'prd' ? 'PRD' : document.replace('-', ' ')} template ${file} cannot be used: ${problem}.`

/** The text a new plan or its issues follow, or null for the built-in shape. A broken choice stops them. */
export function planTemplate(
  root: string,
  env: NodeJS.ProcessEnv,
  document: 'spec' | 'prd' | 'issue' | 'signal',
) {
  const choice = templateFor(root, env, document)
  if (choice.problem)
    throw new CliError(
      templateProblemLine(document, choice),
      EXIT.refused,
      `ask the person to ${change(document)}`,
    )
  return choice.text
}

/** A path as its setting keeps it, once the file is known to work. */
export function templateSetting(
  root: string,
  cwd: string,
  document: Document,
  value: string,
  target: ConfigTarget | 'user',
): string {
  if (value === SETTINGS[TEMPLATE_SETTINGS[document]].default || value === BUILT_IN) return value
  const path = realPath(resolve(cwd, value))
  const local = relative(realPath(root), path)
  const within = inside(realPath(root), path)
  if (target === 'shared' && (!within || dependencyPath(local)))
    throw new CliError(
      `${value} is outside the repository, so it would not work for anyone else.`,
      EXIT.refused,
      'choose a file of the repository, or add --user to keep it for yourself.',
    )
  // One setting for every repository cannot be relative to one of them.
  const file = within && target !== 'user' ? local : path
  const choice = readChoice(root, target, isAbsolute(file) ? file : local, document)
  if (choice.problem)
    throw new CliError(
      templateProblemLine(document, { ...choice, file: value }),
      EXIT.refused,
      `wl template ${document} --default prints one to start from.`,
    )
  return file
}

/** The templates somebody chose here, for wl doctor. */
export const chosenTemplates = (root: string, env: NodeJS.ProcessEnv) =>
  DOCUMENTS.map((document) => ({ document, choice: templateFor(root, env, document) })).filter(
    ({ choice }) => choice.source !== 'built-in' && choice.source !== 'repository',
  )

/** Why a template cannot be used with how to solve it, or nothing when it is right. */
export const templateAdvice = (document: Document, choice: TemplateChoice) =>
  choice.problem ? `${templateProblemLine(document, choice)} To fix it, ${change(document)}` : ''

const NAMED: Record<'spec' | 'prd', RegExp> = {
  spec: /(?:^|[/._ -])(?:spec|specification)[._ -]?template|template[s]?[/._ -]?(?:spec|specification)(?:[._ -]|$)/i,
  prd: /(?:^|[/._ -])(?:prd|product-requirements)[._ -]?template|template[s]?[/._ -]?(?:prd|product-requirements)(?:[._ -]|$)/i,
}

/** Files whose name says that they are a template of a document nobody chose one for. */
export function detectTemplates(root: string, env: NodeJS.ProcessEnv) {
  const files = git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter((file) => /\.(?:md|markdown)$/i.test(file) && !dependencyPath(file))
  return (['spec', 'prd'] as const).flatMap((document) => {
    if (templateFor(root, env, document).source !== 'built-in') return []
    return files
      .filter((file) => NAMED[document].test(file))
      .slice(0, 3)
      .map((file) => {
        const problem = templateProblem(document, normalized(repositoryFile(root, file) ?? ''))
        return { document, file, ...(problem ? { problem } : {}) }
      })
  })
}

/** A template that was found, with the command that chooses it. */
export const detectedLine = ({
  document,
  file,
  problem,
}: ReturnType<typeof detectTemplates>[number]) =>
  problem
    ? `${document} template: ${file}, but ${problem}.`
    : `${document} template: ${file}. Use wl config set ${TEMPLATE_SETTINGS[document]} ${/\s/.test(file) ? `"${file}"` : file} to follow it.`
