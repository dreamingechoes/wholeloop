// Config files may use JSONC, and an invalid file cannot establish that the rule is in effect.
const comments = /"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g
const commas = /"(?:\\[\s\S]|[^"\\])*"|,\s*(?=[}\]])/g
const broadRule = 'wl *'

export function hasRule(settingsText: string): boolean {
  try {
    const source = settingsText
      .replace(comments, (token) => (token.startsWith('"') ? token : ' '))
      .replace(commas, (token) => (token.startsWith('"') ? token : ''))
    const settings = JSON.parse(source)
    const rules = Array.isArray(settings?.permissions)
      ? settings.permissions
      : Object.entries(settings?.permission?.bash ?? {}).map(([resource, effect]) => ({
          action: 'shell',
          resource,
          effect,
        }))
    // A broad default may come first. A later restriction for wl or a subcommand still applies.
    let allowed = false
    for (const rule of rules) {
      if (rule?.action !== 'shell' && rule?.action !== '*') continue
      const resource = rule.resource
      if (typeof resource !== 'string') continue
      if (resource === broadRule) allowed = rule.effect === 'allow'
      else if (
        rule.effect !== 'allow' &&
        (resource === '*' || resource === 'wl' || resource.startsWith('wl '))
      )
        allowed = false
    }
    return allowed
  } catch {
    return false
  }
}
