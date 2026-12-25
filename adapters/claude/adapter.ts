// Claude Code: where it loads skills from, the permission rule that lets them call wl, and where
// its sessions are recorded.

import { join } from 'node:path'
import type { AdapterContext, ClientAdapter, Scope } from '../../src/install/adapter.js'
import { access } from './access.js'
import { headless } from './headless.js'
import { claudeConfigDir as configDir, serverNames } from './servers.js'
import { findSessions, readSession, readToolCalls, toolsUsed } from './sessions.js'

const projectDir = ({ root }: AdapterContext) => {
  if (!root) throw new Error('Project scope needs a git repository.')
  return join(root, '.claude')
}

export const claude: ClientAdapter = {
  id: 'claude',
  headless,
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
  folderAccess: access((context) => [join(configDir(context), 'settings.json')]),
  sandboxNote:
    'If the sandbox of Claude Code is on, the person can add "wl *" to sandbox.excludedCommands in its settings.',
  guidanceFiles: ['CLAUDE.md'],
  // Claude Code sets this for every command it runs; its session file is named after it.
  session: (env) => env.CLAUDE_CODE_SESSION_ID || null,
  environment: {
    sessionVariables: ['CLAUDE_CODE_SESSION_ID'],
    configVariables: ['CLAUDE_CONFIG_DIR'],
    // The last ones choose the account when the model runs in a cloud of the person. Not every name
    // that starts with CLAUDE_CODE_: a session also keeps there what it uses to talk to itself.
    signInVariables: [
      ...['ANTHROPIC_*', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_CLIENT_*'],
      ...['CLAUDE_CODE_USE_*', 'CLAUDE_CODE_SKIP_*_AUTH', 'AWS_BEARER_TOKEN_BEDROCK'],
      ...['AWS_REGION', 'AWS_PROFILE', 'CLOUD_ML_REGION', 'GOOGLE_APPLICATION_CREDENTIALS'],
    ],
  },
  processNames: ['claude'],
  readSession: (id, context) => readSession(join(configDir(context), 'projects'), id),
  findSessions: (root, from, to, context) =>
    findSessions(join(configDir(context), 'projects'), root, from, to),
  toolResultNote: 'MCP tool calls and results are kept in the session JSONL.',
  readToolCalls: (id, tool, since, context) =>
    readToolCalls(join(configDir(context), 'projects'), id, tool, since),
  toolsUsed: (id, since, context) => toolsUsed(join(configDir(context), 'projects'), id, since),
  mcpServers(context) {
    return serverNames(context)
  },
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
