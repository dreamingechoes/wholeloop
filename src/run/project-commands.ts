// The commands that wl check runs or starts for a step, as the project wrote them, so that a refusal of one can be
// told from a refusal that needs a person.
import { existsSync, readFileSync } from 'node:fs'
import { readConfig } from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'

export interface ProjectCommands {
  /** The project's checks and, with an approved spec, the commands that its criteria name. */
  checks: string[]
  /** What serves the app, when the project says it. */
  app?: string
}

/**
 * The commands of the project and of the approved spec. It is only used to understand a refusal, so
 * what cannot be read is left out.
 */
export function projectCommands(work: string, approvedSpec?: string): ProjectCommands {
  const checks: string[] = []
  const commands: ProjectCommands = { checks }
  try {
    checks.push(...detectChecks(work).checks.map(({ command }) => command))
    const app = readConfig(work)?.['app-start']
    if (typeof app === 'string' && app.trim()) commands.app = app.trim()
  } catch {
    // An invalid config is reported by wl check itself.
  }
  if (!approvedSpec || !existsSync(approvedSpec)) return commands
  const { sections } = parseSpec(readFileSync(approvedSpec, 'utf8'))
  for (const line of criterionLines(sections.get('Acceptance criteria') ?? ''))
    for (const check of parseCriterion(line)?.checks ?? [])
      if (check.kind === 'command' || check.kind === 'app') checks.push(check.command)
  return commands
}
