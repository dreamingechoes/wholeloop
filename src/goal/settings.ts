// The settings of the goals of a repository. What was agreed with the person is in the goal itself.
import { readConfig } from '../check/config.js'
import { settingValues } from '../check/settings.js'
import { PATIENCE } from './standing.js'

/** How many attempts in a row without a gain end a goal. */
export function patienceOf(root: string): number {
  try {
    const known = settingValues(readConfig(root)).find(({ key }) => key === 'goal-patience')
    return Number(known?.value) || PATIENCE
  } catch {
    // wl check reports a broken configuration. Where a goal is can still be said.
    return PATIENCE
  }
}
