// Expose configured server names and enablement. Commands, URLs and environment values stay local.
import { readFileSync } from 'node:fs'

export function settingsText(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

export function jsonSettings(file: string) {
  try {
    return JSON.parse(settingsText(file))
  } catch {
    return null
  }
}

const SERVER = /^[a-z0-9][a-z0-9_.-]*$/i
export function enabledServers(entries: Iterable<[string, boolean]>): string[] {
  return [...new Map(entries)]
    .filter(([name, enabled]) => enabled && SERVER.test(name))
    .map(([name]) => name)
    .sort()
}
