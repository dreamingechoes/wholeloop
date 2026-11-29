// Claude Code: where it loads skills from, and the permission rule that lets them call wl.
import { join } from 'node:path'
import type { AdapterContext, ClientAdapter, Scope } from '../../src/install/adapter.js'

const configDir = ({ env, home }: AdapterContext) => env.CLAUDE_CONFIG_DIR || join(home, '.claude')
const projectDir = ({ root }: AdapterContext) => {
  if (!root) throw new Error('Project scope needs a git repository.')
  return join(root, '.claude')
}

export const claude: ClientAdapter = {
  id: 'claude',
  label: 'Claude Code',
  skillsDir: (scope: Scope, context) =>
    join(scope === 'user' ? configDir(context) : projectDir(context), 'skills'),
  settingsFile: (scope: Scope, context) =>
    scope === 'user'
      ? join(configDir(context), 'settings.json')
      : join(projectDir(context), 'settings.local.json'),
  // A Bash rule matches the command as written, so skills always call plain `wl ...`.
  rule: 'Bash(wl:*)',
  ruleSnippet: '{ "permissions": { "allow": ["Bash(wl:*)"] } }',
  guidanceFiles: ['CLAUDE.md'],
  hasRule(settingsText) {
    try {
      const allow = JSON.parse(settingsText)?.permissions?.allow
      return (
        Array.isArray(allow) && allow.some((entry) => /^Bash\(wl( |:\*|\))/.test(String(entry)))
      )
    } catch {
      return false
    }
  },
}
