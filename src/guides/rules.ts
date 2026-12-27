// The form of the setting that gives each model its guide, apart from the files that it names, so that
// the settings can read it without them (#583).
import { ANGLE_NAME } from '../angles/files.js'

export interface Rule {
  pattern: string
  name: string
}

const EXAMPLE = '"local/*=short-own"'

/** Pure. A model can have an equals sign or a colon, so the name goes after the last one. */
export function parseRules(value: string): { rules: Rule[] } | { problem: string } {
  const rules: Rule[] = []
  for (const entry of value.split(',').map((entry) => entry.trim())) {
    const at = entry.lastIndexOf('=')
    const [pattern, name] = [entry.slice(0, Math.max(at, 0)).trim(), entry.slice(at + 1).trim()]
    if (!pattern || /\s/.test(pattern))
      return { problem: `guides needs a model and its guide, such as ${EXAMPLE}.` }
    if (!ANGLE_NAME.test(name))
      return { problem: `guides needs the name of a guide after ${pattern}=.` }
    if (rules.some((rule) => rule.pattern === pattern))
      return { problem: `guides has ${pattern} twice.` }
    rules.push({ pattern, name })
  }
  return { rules }
}

/** The rules of a setting. One that cannot be read gives none, and `wl doctor` tells it. */
export function rulesOf(value: unknown): Rule[] {
  const parsed = typeof value === 'string' && value ? parseRules(value) : { rules: [] }
  return 'rules' in parsed ? parsed.rules : []
}
