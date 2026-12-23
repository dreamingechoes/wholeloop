// The commands wl check runs for a step, as the project wrote them, so that a refusal of one can be
// told from a refusal that needs a person.
import { existsSync, readFileSync } from 'node:fs'
import { detectChecks } from '../check/detect.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec } from '../plan/spec.js'

/** The project's checks and, with an approved spec, the commands that its criteria name. */
export function projectCommands(work: string, approvedSpec?: string): string[] {
  const commands: string[] = []
  try {
    commands.push(...detectChecks(work).checks.map(({ command }) => command))
  } catch {
    // An invalid config is reported by wl check itself.
  }
  if (!approvedSpec || !existsSync(approvedSpec)) return commands
  const { sections } = parseSpec(readFileSync(approvedSpec, 'utf8'))
  for (const line of criterionLines(sections.get('Acceptance criteria') ?? ''))
    for (const check of parseCriterion(line)?.checks ?? [])
      if (check.kind === 'command' || check.kind === 'app') commands.push(check.command)
  return commands
}
