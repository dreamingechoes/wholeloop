// The message of the commit wl build start makes for a changed config (#247). It names what
// changed: a subject that always said "declare the checks" mislabelled a change of one setting.
import type { Check } from '../check/config.js'

const SUBJECT = 'chore(wholeloop): '
const MAX_SUBJECT = 72

type Fields = Record<string, unknown>

const shown = (value: unknown) =>
  value === undefined ? 'removed' : typeof value === 'string' ? value : JSON.stringify(value)

/** The subject and body for the config commit, from the config at HEAD and the one to commit. */
export function settingsCommitMessage(
  before: Fields | null,
  after: Fields,
  checks: readonly Check[],
): string {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])]
  const changed = keys.filter((key) => JSON.stringify(before?.[key]) !== JSON.stringify(after[key]))
  const declares = before === null || changed.includes('checks')
  const settings = changed.filter((key) => key !== 'checks')
  const list =
    settings.length === 1
      ? settings[0]
      : `${settings.slice(0, -1).join(', ')} and ${settings.at(-1)}`
  const update = `update the ${list} setting${settings.length === 1 ? '' : 's'}`
  let subject = !settings.length
    ? `${SUBJECT}${declares ? 'declare the checks for this project' : 'update the config'}`
    : `${SUBJECT}${declares ? 'declare the checks and ' : ''}${update}`
  // Too many settings for one subject line: the body still names each.
  if (subject.length > MAX_SUBJECT)
    subject = `${SUBJECT}${declares ? 'declare the checks and ' : ''}update the settings`
  return [
    subject,
    '',
    ...(declares
      ? [
          'wl runs these commands to decide whether a change works:',
          '',
          ...checks.map((check) => `- ${check.name}: ${check.command}`),
          '',
        ]
      : []),
    ...(settings.length
      ? ['Settings changed:', '', ...settings.map((key) => `- ${key}: ${shown(after[key])}`), '']
      : []),
  ].join('\n')
}
