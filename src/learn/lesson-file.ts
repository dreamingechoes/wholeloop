// Adopt advice in the documentation for its subject. Executable configuration and hooks
// enforce checks and conventions, but a lesson suggests guidance for the next build to read.
import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { repositoryFile } from '../rules/files.js'
import { guidanceFile, ruleDocuments, templates } from '../rules/inventory.js'
import { markdownHeadings } from '../shared/markdown-headings.js'
import type { Lesson } from './lessons.js'

const HEADINGS = {
  commit: /^(?:commit(?: messages?| conventions?)?|commits)(?:\b|$)/i,
  check: /^(?:checks?|tests?|testing|verification|running (?:the )?tests)\b/i,
  pr: /^(?:pull requests?|prs|proposing changes)\b/i,
}

function subject({ pattern, id }: Lesson): keyof typeof HEADINGS | 'guidance' {
  const check = id.startsWith('first-attempt:') ? id.slice('first-attempt:'.length) : ''
  if (/^(?:commit(?:lint|-message|-msg)|commit)$/.test(check)) return 'commit'
  if (/^(?:pr(?:-template|-title|-body)?|pull-request(?:-template)?)$/.test(check)) return 'pr'
  return pattern === 'first-attempt' || pattern === 'unverified-tests' || pattern === 'failing-base'
    ? 'check'
    : 'guidance'
}

function lessonFile(root: string, env: NodeJS.ProcessEnv, lesson: Lesson): string | undefined {
  const kind = subject(lesson)
  const docs = ruleDocuments(root, env)
  const guidance = guidanceFile(root, env)
  if (kind !== 'guidance') {
    const knowledge = docs.filter(({ knowledgeKind }) => knowledgeKind === 'repository')
    const owned = knowledge.find(
      ({ file }) =>
        markdownHeadings(repositoryFile(root, file) ?? '').some(
          ({ title }) =>
            HEADINGS[kind].test(title) ||
            (kind === 'check' && /\b(?:commands|gotchas|builds?)\b/i.test(title)),
        ) ||
        (kind === 'check' && /(?:commands|gotchas|checks|testing)\.md$/i.test(file)),
    )
    if (owned) return owned.file
    const files = [...new Set([...docs.map(({ file }) => file), 'README.md'])]
    const guide = files.find((file) =>
      markdownHeadings(repositoryFile(root, file) ?? '').some(({ title }) =>
        HEADINGS[kind].test(title),
      ),
    )
    if (guide) return guide
    if (kind === 'pr') return templates(root)[0]?.file ?? guidance ?? newGuidance(root)
    const contribution = docs.find(({ kind }) => kind === 'contribution')?.file
    if (contribution) return contribution
  }
  return guidance ?? newGuidance(root)
}

function newGuidance(root: string): string | undefined {
  // An unreadable or external symlink is not a suitable path for a guidance edit.
  return lstatSync(join(root, 'AGENTS.md'), { throwIfNoEntry: false }) ? undefined : 'AGENTS.md'
}

/**
 * Each lesson with the document of the repository where its advice belongs, when there is one. It
 * writes nothing.
 */
export function withLessonFiles(root: string, env: NodeJS.ProcessEnv, lessons: Lesson[]): Lesson[] {
  return lessons.map((lesson) => {
    const file = lessonFile(root, env, lesson)
    return file ? { ...lesson, file } : lesson
  })
}
