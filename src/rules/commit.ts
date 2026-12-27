// Read static commit conventions before hooks. Dynamic config is still enforced by the hooks.
import { subjectProblem } from '../build/message.js'
import { repositoryFile } from './files.js'
import type { RepositoryRule } from './inventory.js'

const HEADER = /^([\w-]+)(?:\(([^)]+)\))?!?: (\S.*)$/
const RULES = [
  'header-max-length',
  'header-min-length',
  'type-empty',
  'type-enum',
  'type-case',
  'scope-empty',
  'scope-enum',
  'scope-case',
  'subject-empty',
  'subject-full-stop',
  'subject-case',
] as const

function hasCase(text: string, style: string) {
  if (style === 'lower-case') return text === text.toLowerCase()
  if (style === 'upper-case') return text === text.toUpperCase()
  if (style === 'sentence-case') return /^[A-Z]/.test(text)
  if (style === 'start-case') return text.split(/\s+/).every((word) => /^[A-Z]/.test(word))
  if (style === 'camel-case') return /^[a-z][A-Za-z0-9]*$/.test(text)
  if (style === 'pascal-case') return /^[A-Z][A-Za-z0-9]*$/.test(text)
  if (style === 'kebab-case') return /^[a-z][a-z0-9-]*$/.test(text)
  if (style === 'snake-case') return /^[a-z][a-z0-9_]*$/.test(text)
  return undefined
}

/** The rules of a commit configuration that can be read without running it. */
export function commitClauses(config: string) {
  return RULES.flatMap((name) => {
    const rule = new RegExp(
      `['"]?${name}['"]?\\s*:\\s*\\[\\s*([12]),\\s*['"]?(always|never)['"]?\\s*(?:,\\s*(\\[[^\\]]*\\]|[^\\]]+?))?\\s*\\]`,
    ).exec(config)
    return rule ? [{ name, rule }] : []
  })
}

/**
 * What a subject breaks, with the rule and its file, or null. Without rules in the repository it
 * has to be a Conventional Commit.
 */
export function commitProblem(
  root: string,
  header: string,
  sources: readonly RepositoryRule[],
): string | null {
  const file = sources.find(({ kind }) => kind === 'commit convention')?.file
  const config = file && repositoryFile(root, file)
  if (!file || !config) return subjectProblem(header)
  const quote = (rule: string) => `The commit message conflicts with ${file}: ${rule}.`
  const [, type = '', scope = '', subject = ''] = HEADER.exec(header) ?? []
  const conventional =
    /['"]?extends['"]?\s*:\s*\[?\s*['"]@commitlint\/config-conventional['"]/.test(config)
  if (conventional && (!type || !subject))
    return quote('@commitlint/config-conventional requires a Conventional Commit subject')
  let declared = conventional
  for (const { name, rule } of commitClauses(config)) {
    declared = true
    if (rule[1] !== '2') continue
    const field = name.startsWith('type-') ? type : name.startsWith('scope-') ? scope : subject
    const value = (rule[3] ?? '').trim()
    const values = value
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((item) => item.trim().replace(/^["']|["']$/g, ''))
    const first = values[0] ?? ''
    const condition =
      name === 'header-max-length'
        ? header.length <= Number(first)
        : name === 'header-min-length'
          ? header.length >= Number(first)
          : name.endsWith('-empty')
            ? !field
            : !field
              ? undefined
              : name.endsWith('-enum')
                ? values.includes(field)
                : name.endsWith('-case')
                  ? values.some((style) => hasCase(field, style) !== false)
                  : field.endsWith(first)
    if (condition !== undefined && condition !== (rule[2] === 'always')) return quote(rule[0])
  }
  if (conventional && subject.endsWith('.') && !config.includes('subject-full-stop'))
    return quote('@commitlint/config-conventional requires a subject without a trailing period')
  return declared ? null : subjectProblem(header)
}
