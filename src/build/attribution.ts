// Some clients teach their model to sign its work, and the signature arrives inside the reason of a
// commit. It is taken out before anything is recorded, so the pull request and the release notes,
// which start from the same reason, never repeat it (#481).
import type { Config } from '../check/config.js'
import { SETTINGS } from '../check/settings.js'

const CO_AUTHOR = /^\s*co-authored-by:\s*(\S.*?)\s*$/i

/**
 * A line that signs the work of a tool. A reason wrapped by its author can have these words at the
 * start of a line in the middle of a sentence, so they only count in a paragraph of their own.
 */
export const GENERATED =
  /^\s*(?:\p{Extended_Pictographic}[\p{M}\p{Cf}]*\s*)?Generated (?:with|by)\b/u

interface Reason {
  /** The reason without what only attributes the work. */
  why: string
  coAuthors: string[]
  /** Every line that was taken out, as it was written. */
  signed: string[]
}

/**
 * The reason of a commit without the signature of a tool, and what was taken out. People who are
 * named as authors come back apart, because only a person can decide that they stay.
 */
export function withoutAttribution(text: string): Reason {
  const coAuthors: string[] = []
  const signed: string[] = []
  const paragraphs = text.split(/\n\s*\n/).flatMap((paragraph) => {
    const lines = paragraph.split('\n').filter((line) => line.trim())
    const kept = lines.filter((line) => {
      const author = CO_AUTHOR.exec(line)?.[1]
      if (author) coAuthors.push(author)
      return !author
    })
    const generated = kept.length === 1 && GENERATED.test(kept[0] ?? '')
    signed.push(...lines.filter((line) => generated || !kept.includes(line)).map((l) => l.trim()))
    return generated || !kept.length ? [] : [kept.join('\n')]
  })
  return { why: paragraphs.join('\n\n'), coAuthors: [...new Set(coAuthors)], signed }
}

/** A choice of the repository wins over the person's own, as for the other personal settings. */
export function keepsAttribution(repository: Config | null, user: Config | null): boolean {
  const value = repository?.attribution ?? user?.attribution ?? SETTINGS.attribution.default
  return value === 'keep'
}
