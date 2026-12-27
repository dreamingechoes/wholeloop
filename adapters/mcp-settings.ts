// Expose configured server names and enablement. Commands, URLs and environment values stay local.
import { readFileSync } from 'node:fs'

/** The text of a settings file, or nothing when it is not there. */
export function settingsText(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/**
 * The text of a settings file as data, or null when it is not valid JSON. The caller has to look at
 * each field.
 */
export function jsonSettings(file: string) {
  try {
    return JSON.parse(settingsText(file))
  } catch {
    return null
  }
}

const SERVER = /^[a-z0-9][a-z0-9_.-]*$/i

/**
 * The names of the servers that are on, without repeating any. The last entry of a name decides.
 */
export function enabledServers(entries: Iterable<[string, boolean]>): string[] {
  return [...new Map(entries)]
    .filter(([name, enabled]) => enabled && SERVER.test(name))
    .map(([name]) => name)
    .sort()
}
