// Finds a check that says nothing of the files that decide it (#664). wl follows the words of a command, so
// one without a file, a target or a tool of the project needs the person to name them once.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { words } from '../build/altered.js'
import type { Check } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'

/**
 * The first check whose command names no tool and no file that wl knows how to follow, or
 * undefined.
 */
export function unfollowed(root: string, checks: readonly Check[]): Check | undefined {
  const { checks: usual, targets, prepare } = conventionsIn(root)
  const known = new Set(
    [...usual, ...targets, ...prepare].flatMap(({ command }) => words(command).slice(0, 1)),
  )
  const named = new Set(targets.flatMap(({ command }) => words(command).slice(-1)))
  return checks.find(
    ({ command }) =>
      !words(command).some(
        (word) =>
          known.has(word) || named.has(word) || (/[./]/.test(word) && existsSync(join(root, word))),
      ),
  )
}
