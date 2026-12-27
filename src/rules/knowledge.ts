// Follow local Markdown references from the repository's entry points. A folder's README
// can state an explicit order, which we preserve without inferring an order from prose.
import { basename, dirname, join, normalize } from 'node:path'
import { markdownHeadings, markdownSection } from '../shared/markdown-headings.js'
import { repositoryEntries, repositoryFile } from './files.js'
import type { RepositoryRule } from './inventory.js'
import { ruleMetadata } from './metadata.js'

const PATH = /(?:^|[\s(`"'<>])((?:\.\/?[\w.-]+|[\w-]+\/)[\w./-]*)(?=$|[\s)`"'<>.,:])/gm

function referencedFolders(text: string) {
  return [...text.matchAll(PATH)].flatMap((match) => {
    const path = normalize(match[1] ?? '')
    if (path === '.' || path.startsWith('..') || path.startsWith('/')) return []
    if (/\.md$/i.test(path)) return /(?:^|\/)readme\.md$/i.test(path) ? [dirname(path)] : []
    return [path]
  })
}

function knowledgeKind(file: string, text: string): NonNullable<RepositoryRule['knowledgeKind']> {
  if (/readme\.md$/i.test(file)) return 'repository'
  const names = [file, ...markdownHeadings(text).map(({ title }) => title)].join(' ')
  if (/templates?/i.test(names)) return 'templates'
  if (/(?:design|tokens|components?|layout|visual|styling|page.pattern|\bui\b)/i.test(names))
    return 'design'
  if (/(?:writing|copy|editorial|tone|content|fact.check|proofread)/i.test(names)) return 'writing'
  return 'repository'
}

function precedence(text: string, files: string[]) {
  const section = markdownHeadings(text).find(({ title }) =>
    /(?:precedence|priority|read.*order|order of)/i.test(title),
  )
  const order = section
    ? markdownSection(text, section.title)
    : /^(?:\*\*)?(?:Precedence|Priority|Order of files)(?:\*\*)?:[^\n]*(?:\n(?:\s*[-*]|\s*\d+\.)[^\n]*)*/im.exec(
        text,
      )?.[0]
  if (!order) return []
  const names = [...order.matchAll(/([\w./-]+\.md)\b/gi)].flatMap((match) => {
    const path = normalize(match[1] ?? '')
    return files.filter((file) => file === path || file.endsWith(`/${path}`))
  })
  return [...new Set(names)]
}

/**
 * The documents in the folders that the guidance names. The order of a README counts only when it
 * writes one.
 */
export function knowledgeRules(root: string, guidance: RepositoryRule[]): RepositoryRule[] {
  const folders = new Set(
    guidance.flatMap(({ file }) => referencedFolders(repositoryFile(root, file) ?? '')),
  )
  const rules = new Map<string, RepositoryRule>()
  for (const dir of folders) {
    const files = repositoryEntries(root, dir)
      .filter((file) => /\.md$/i.test(file))
      .map((file) => join(dir, file))
    const readme = files.find((file) => /\/readme\.md$/i.test(file))
    const order = readme ? precedence(repositoryFile(root, readme) ?? '', files) : []
    for (const file of [...new Set([...(readme ? [readme] : []), ...order, ...files])]) {
      const text = repositoryFile(root, file)
      if (text === null) continue
      const agent = /(?:^|\/)agents\//.test(file) && ruleMetadata(text, basename(file, '.md'))
      if (agent) {
        rules.set(file, { kind: 'guidance', file, ...agent })
        continue
      }
      // A native agent without a declared description stays visible but cannot be bound.
      if (/(?:^|\/)\.[^/]+\/agents\//.test(file) && basename(file).toLowerCase() !== 'readme.md') {
        rules.set(file, { kind: 'guidance', file, name: basename(file, '.md'), description: '' })
        continue
      }
      rules.set(file, {
        kind: 'guidance',
        file,
        knowledgeKind: knowledgeKind(file, text),
        ...(file === readme && order.length > 1 ? { precedence: order } : {}),
      })
    }
  }
  return [...rules.values()]
}

/** Whether a text is about how something looks. */
export const visualWork = (text: string) =>
  /\b(?:ui|frontend|front-end|layouts?|styling|visual|components?|pages?|styles?|css|scss)\b|\.(?:tsx|jsx|vue|svelte)\b/i.test(
    text,
  )

/** Whether a text is about words that people will read. */
export const writingWork = (text: string) =>
  /\b(?:writing|copy|editorial|wording|copywriting|articles?|blog|posts?|content|tone|fact.check|proofread|claims? in (?:a |the )?draft|draft (?:copy|before publishing))\b/i.test(
    text,
  )
