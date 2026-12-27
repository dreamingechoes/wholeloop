// Who approves a plan and what writing it took, which a change and an initiative record the same way.
import { readConfig } from '../check/config.js'
import { repositoryPreferences } from '../rules/inventory.js'
import type { splitSpend } from './budget.js'

/**
 * Who an approval is recorded as (#257). Only with approvals none may the agent approve its own
 * plan; at any other level the command stands for the person's own words, and says so, so a run
 * where they never answered shows the step anyway.
 */
export function approver(root: string, env: NodeJS.ProcessEnv): 'person' | 'agent' {
  try {
    return repositoryPreferences(root, env, readConfig(root)).approvals.value === 'none'
      ? 'agent'
      : 'person'
  } catch {
    // A broken config is reported by wl check; the stricter reading applies meanwhile.
    return 'person'
  }
}

/** Says that the person approved it only when they did. */
export const approvedLine = (by: 'person' | 'agent', slug: string) =>
  by === 'person' ? `Approved by the person: ${slug}` : `Approved ${slug}`

export type Split = ReturnType<typeof splitSpend>

/** Exploring and writing as recorded and reported: null for both when the split is unknown. */
export const splitFields = (split: Split) => ({
  exploring: split?.exploring ?? null,
  writing: split?.writing ?? null,
})
