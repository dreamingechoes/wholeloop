// Known paths identify the kind of work; only an unnamed change relies on its description. Generic words
// from approval, checks and release headings must not select unrelated repository skills.

import { git } from '../shared/git.js'
import { markdownSection } from '../shared/markdown-headings.js'
import { dependencyPath } from './files.js'
import type { RepositoryRule, RuleStep } from './inventory.js'
import { visualWork, writingWork } from './knowledge.js'
import { isAgent } from './metadata.js'
import { pathPattern } from './ownership.js'

const COMMON = new Set([
  'about',
  'before',
  'change',
  'code',
  'edit',
  'file',
  'follow',
  'from',
  'have',
  'make',
  'need',
  'only',
  'repository',
  'skill',
  'team',
  'that',
  'their',
  'this',
  'when',
  'with',
  'work',
  'review',
  'release',
  'build',
  'plan',
  'check',
  'result',
  'spec',
  'commit',
  'approve',
  'step',
  'use',
])
const words = (value: string) =>
  new Set(
    (value.toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? [])
      .flatMap((word) => word.split('-'))
      .map((word) => word.replace(/s$/, ''))
      .filter((word) => word.length >= 3 && !COMMON.has(word)),
  )

// Paths in a plan are the best evidence available until the build records its actual delta.
const PATH =
  /(?:^|[\s`'"(])((?:\.\/)?[\w.*-]+(?:\/[\w.*?-]+)*\/|(?:\.\/)?[\w.*-]+(?:\/[\w.*?-]+)+|[\w*-]+\.(?:[cm]?[jt]sx?|vue|svelte|s?css|mdx?|py|rb|go|rs|html))(?=$|[\s`'"),;:])/gm
const pathsIn = (text: string) =>
  [...text.matchAll(PATH)].flatMap((match) => {
    const path = (match[1] ?? '').replace(/^\.\//, '').replace(/[.,]+$/, '')
    return path && !dependencyPath(path) ? [path] : []
  })

const visualPath = (path: string) =>
  /(?:^|\/)(?:components?|layouts?|pages|styles?|ui|frontend)(?:\/|\.|$)|\.(?:tsx|jsx|vue|svelte|css|scss|html)$/i.test(
    path,
  )
const writingPath = (path: string) =>
  /(?:^|\/)(?:content|posts?|articles?|blog|editorial|docs)(?:\/|$)|\.(?:md|mdx)$/i.test(path)

/**
 * What a change is about. The files that it touches say it better than its description, so the
 * words count only when there are no files.
 */
export function changeScope(description: string, actualPaths?: readonly string[]) {
  const sections = ['Goal', 'Context', 'Acceptance criteria', 'Changes', 'Scope'].flatMap(
    (heading) => markdownSection(description, heading) ?? [],
  )
  const text = sections.length ? sections.join('\n') : description
  const paths = (actualPaths ?? pathsIn(text)).filter((path) => !dependencyPath(path))
  const knownPaths = actualPaths !== undefined || paths.length > 0
  return {
    text,
    paths,
    knownPaths,
    words: words(text),
    visual: knownPaths ? paths.some(visualPath) : visualWork(text),
    writing: knownPaths ? paths.some(writingPath) : writingWork(text),
  }
}

type Scope = ReturnType<typeof changeScope>

/**
 * Whether a skill or an agent of the repository is for this change. One that names paths needs one
 * of them.
 */
export function matchesRule(rule: RepositoryRule, scope: Scope, step?: RuleStep): boolean {
  if (!rule.description) return false
  const declared = pathsIn(rule.description)
  if (
    declared.length &&
    scope.knownPaths &&
    !declared.some((path) => scope.paths.some((changed) => pathPattern(path)?.test(changed)))
  )
    return false
  // A topical match cannot turn an editorial instruction into a component rule, or vice versa.
  const visual = visualWork(rule.description)
  const writing = writingWork(rule.description)
  if (visual || writing) return (visual && scope.visual) || (writing && scope.writing)
  if (
    step === 'review' &&
    /\b(?:code review|pull request review|review (?:any |a |all |the )?(?:pull requests?|changes?|code))\b/i.test(
      rule.description,
    )
  )
    return true
  const described = words(rule.description)
  return (
    [...described].filter((word) => scope.words.has(word)).length >=
    Math.min(2, described.size || 2)
  )
}

/** Whether a document helps in this step of this change. */
export function relevantKnowledge(rule: RepositoryRule, scope: Scope, step: RuleStep) {
  if (isAgent(rule)) return matchesRule(rule, scope, step)
  return (
    !rule.knowledgeKind ||
    rule.knowledgeKind === 'repository' ||
    (rule.knowledgeKind === 'design' && scope.visual) ||
    (rule.knowledgeKind === 'writing' && scope.writing) ||
    (rule.knowledgeKind === 'templates' && ['plan', 'pr', 'release'].includes(step))
  )
}

/** The files of a change, or undefined when Git cannot say, which is not the same as none. */
export function changedRulePaths(
  root: string,
  base: string | null,
  tree: string | null | undefined,
) {
  if (!base || !tree) return undefined
  try {
    return git(root, ['diff', '--no-renames', '--name-only', '-z', base, tree])
      .split('\0')
      .filter(Boolean)
  } catch {
    return undefined
  }
}
