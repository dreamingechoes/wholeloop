// Prose may require a decision that an explicit approval setting would skip. Quote
// the sentence and flag the possible conflict without silently interpreting it.

import { repositoryFile } from './files.js'
import type { RepositoryRule } from './inventory.js'
import { declarations } from './order.js'

/**
 * Sentences about commits or approvals that no setting takes in. They are shown and change nothing.
 */
export function unreadGuidance(root: string, rules: RepositoryRule[], approvals: string) {
  return rules
    .filter(({ kind }) => kind === 'guidance' || kind === 'contribution')
    .flatMap(({ file }) => {
      const text = repositoryFile(root, file) ?? ''
      let fence = ''
      return text
        .replace(/<!--[\s\S]*?-->/g, '')
        .split(/\r?\n/)
        .flatMap((line) => {
          const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
          if (marker) {
            if (!fence) fence = marker
            else if (marker[0] === fence[0] && marker.length >= fence.length) fence = ''
            return []
          }
          if (fence || declarations(line).size) return []
          const sentence = line.trim()
          if (
            !/\b(?:commit(?:s|ting)?|push(?:es|ing)?|approvals?)\b/i.test(sentence) ||
            !/\b(?:never|only|unless|must|ask|require[sd]?|permission|do not|don't|should)\b/i.test(
              sentence,
            )
          )
            return []
          const conflict =
            approvals !== 'spec-and-result' &&
            /\bcommit(?:s|ting)?\b/i.test(sentence) &&
            /\b(?:ask(?:ed)?|approv(?:al|ed|e)|permission|owner|person)\b/i.test(sentence)
          return [
            {
              file,
              text: sentence,
              ...(conflict
                ? {
                    possibleConflict: `May conflict with approvals: ${approvals}. Use Approvals: \`spec-and-result\` to require result approval.`,
                  }
                : {}),
            },
          ]
        })
    })
}

/** The sentences about commits or approvals that no setting takes in, as a person reads them. */
export const unreadLines = (rules: ReturnType<typeof unreadGuidance>) =>
  rules.flatMap(({ file, text, possibleConflict }) => [
    `Unread rule in ${file}: ${text}`,
    ...(possibleConflict ? [possibleConflict] : []),
  ])
