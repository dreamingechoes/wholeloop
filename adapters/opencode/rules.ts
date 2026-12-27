// Config files may use JSONC, and an invalid file cannot establish that the rule is in effect.
const comments = /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g
const commas = /"(?:\\[\s\S]|[^"\\])*"|,\s*(?=[}\]])/g
const broadRule = 'wl *'

interface Rule {
  action?: unknown
  resource?: unknown
  effect?: unknown
}

/**
 * The settings of the client as data, without their comments. It throws when they are not valid.
 */
export function parseSettings(text: string) {
  return JSON.parse(
    text
      .replace(comments, (token) => (token.startsWith('"') ? token : ' '))
      .replace(commas, (token) => (token.startsWith('"') ? token : '')),
  )
}

/** The shell rules in order, from the permissions list or the older bash map; null when invalid. */
function shellRules(settingsText: string): { resource: string; effect: unknown }[] | null {
  try {
    const settings = parseSettings(settingsText)
    const rules: Rule[] = Array.isArray(settings?.permissions)
      ? settings.permissions
      : Object.entries(settings?.permission?.bash ?? {}).map(([resource, effect]) => ({
          action: 'shell',
          resource,
          effect,
        }))
    return rules.flatMap((rule) =>
      (rule?.action === 'shell' || rule?.action === '*') && typeof rule.resource === 'string'
        ? [{ resource: rule.resource, effect: rule.effect }]
        : [],
    )
  } catch {
    return null
  }
}

/** Whether every `wl` command is allowed. A later rule that asks or refuses takes it away. */
export function hasRule(settingsText: string): boolean {
  // A broad default may come first. A later restriction for wl or a subcommand still applies.
  let allowed = false
  for (const { resource, effect } of shellRules(settingsText) ?? []) {
    if (resource === broadRule) allowed = effect === 'allow'
    else if (
      effect !== 'allow' &&
      (resource === '*' || resource === 'wl' || resource.startsWith('wl '))
    )
      allowed = false
  }
  return allowed
}

/**
 * What a shell command other than wl gets from this file's rules, the last matching rule winning,
 * or null when the file sets nothing for it (#246). OpenCode itself allows every shell command,
 * so a file with no such rule leaves them running without asking.
 */
export function otherShellEffect(settingsText: string): string | null {
  let effect: string | null = null
  for (const rule of shellRules(settingsText) ?? [])
    if (rule.resource === '*' && typeof rule.effect === 'string') effect = rule.effect
  return effect
}
