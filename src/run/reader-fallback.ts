// A client that cannot serve a reader may yield that one question. A weak
// answer or a problem of the checkout has to stay with its author (#747).
import { readConfig } from '../check/config.js'
import { resolvedSetting } from '../check/settings.js'
import { readUserConfig } from '../state/store.js'
import type { Choice } from './choice.js'
import type { ProjectProblem } from './project-problem.js'

/** In repository order or, in its absence, the person's order. A bare client
 * gets its own default model, even when the previous client named one. */
export function readerFallback(root: string, store: string): Choice[] {
  const { value } = resolvedSetting('reader-fallback', readConfig(root), readUserConfig(store))
  if (!value) return []
  return String(value)
    .split(',')
    .map((entry) => {
      const [client = '', ...model] = entry.trim().split(':')
      return { client, model: model.join(':') || null }
    })
}

/** A service outage can be common to the whole environment. Only account stops allow a change. */
export function accountBlocked(problem: ProjectProblem | undefined) {
  return problem?.kind === 'limit' || problem?.kind === 'sign-in'
}

/** Only an identified account problem can spend another turn. Each client
 * gets one place for this question, even when two entries name different models. */
export function nextReader(
  wanted: Choice,
  tried: readonly Choice[],
  problem: ProjectProblem | undefined,
  others: readonly Choice[],
): Choice | undefined {
  if (!accountBlocked(problem)) return undefined
  const used = new Set([wanted.client, ...tried.map(({ client }) => client)])
  return others.find(({ client }) => !used.has(client))
}
