// Skills and repository agents both declare their intended use in front matter.
export function ruleMetadata(text: string, folder: string) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
  if (!header) return null
  const name = (/^name:\s*(.+)$/m.exec(header)?.[1] ?? folder).trim().replace(/^["']|["']$/g, '')
  const description = /^description:[ \t]*(.*)((?:\r?\n[ \t]+.*)*)/m.exec(header)
  const summary =
    description &&
    `${(description[1] ?? '').replace(/^[>|][-+]?$/, '')} ${description[2] ?? ''}`
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/\s+/g, ' ')
  return summary && /^[a-z0-9][a-z0-9-]*$/.test(name) ? { name, description: summary } : null
}

// Agent descriptions scope guidance without changing the existing public rule-kind contract.
export function isAgent(rule: { kind: string; name?: string; description?: string }) {
  return rule.kind === 'guidance' && rule.name !== undefined && rule.description !== undefined
}
