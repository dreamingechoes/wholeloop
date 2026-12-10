// Claude Code: where it loads skills from, the permission rule that lets them call wl, and where
// its sessions are recorded.
import { join } from 'node:path'
import type { AdapterContext, ClientAdapter, Scope } from '../../src/install/adapter.js'
import { findSessions, readSession } from './sessions.js'

const configDir = ({ env, home }: AdapterContext) => env.CLAUDE_CONFIG_DIR || join(home, '.claude')
const projectDir = ({ root }: AdapterContext) => {
  if (!root) throw new Error('Project scope needs a git repository.')
  return join(root, '.claude')
}

export const claude: ClientAdapter = {
  id: 'claude',
  label: 'Claude Code',
  invoke: (skill, args) => `/${skill}${args ? ` ${args}` : ''}`,
  skillsDir: (scope: Scope, context) =>
    join(scope === 'user' ? configDir(context) : projectDir(context), 'skills'),
  settingsFile: (scope: Scope, context) =>
    scope === 'user'
      ? join(configDir(context), 'settings.json')
      : join(projectDir(context), 'settings.local.json'),
  settingsFiles: (scope, context) =>
    scope === 'project' ? [join(projectDir(context), 'settings.json')] : [],
  // A Bash rule matches the command as written, so skills always call plain `wl ...`.
  rule: 'Bash(wl:*)',
  ruleSnippet: '{ "permissions": { "allow": ["Bash(wl:*)"] } }',
  guidanceFiles: ['CLAUDE.md'],
  // Claude Code sets this for every command it runs; its session file is named after it.
  session: (env) => env.CLAUDE_CODE_SESSION_ID || null,
  environment: {
    sessionVariables: ['CLAUDE_CODE_SESSION_ID'],
    configVariables: ['CLAUDE_CONFIG_DIR'],
  },
  processNames: ['claude'],
  readSession: (id, context) => readSession(join(configDir(context), 'projects'), id),
  findSessions: (root, from, to, context) =>
    findSessions(join(configDir(context), 'projects'), root, from, to),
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
