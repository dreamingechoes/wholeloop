// Codex discovers skills separately from its configuration and rollout files (#191, #192).

import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { AdapterContext, ClientAdapter } from '../../src/install/adapter.js'
import { enabledServers, settingsText } from '../mcp-settings.js'
import { access } from './access.js'
import { headless } from './headless.js'
import { findSessions, readSession, readToolCalls, toolsUsed } from './sessions.js'

const configDir = ({ env, home }: AdapterContext) => env.CODEX_HOME || join(home, '.codex')
const projectRoot = ({ root }: AdapterContext) => {
  if (!root) throw new Error('Project scope needs a git repository.')
  return root
}

const RULE = 'prefix_rule(pattern = ["wl"], decision = "allow")'
const rulesDir = (scope: 'user' | 'project', context: AdapterContext) =>
  join(scope === 'user' ? configDir(context) : join(projectRoot(context), '.codex'), 'rules')

export const codex: ClientAdapter = {
  id: 'codex',
  headless,
  label: 'Codex',
  invoke: (skill, args) => `$${skill}${args ? ` ${args}` : ''}`,
  skillsDir: (scope, context) =>
    join(scope === 'user' ? context.home : projectRoot(context), '.agents', 'skills'),
  settingsFile: (scope, context) => join(rulesDir(scope, context), 'default.rules'),
  settingsFiles(scope, context) {
    const dir = rulesDir(scope, context)
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter(
          (entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.rules'),
        )
        .map((entry) => join(dir, entry.name))
        .sort()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  },
  rule: RULE,
  ruleSnippet: RULE,
  installNotes: [
    'Codex sandbox: approve individual requests or use a workspace permission profile.',
    '  Set features.network_proxy = true in config and network.enabled = true in the profile.',
    '  Worktree setup (for example, npm ci): allow the package registry host in network.domains.',
    '  Checks that start a server: use network.allow_local_binding = true and allow only the loopback host in network.domains.',
    '  wl learn against a live site: allow only that site’s host in network.domains.',
    '  wl pr and wl release: allow only the GitHub API and HTTPS origin hosts in network.domains.',
    '  See adapters/codex/README.md for the settings and their scope.',
  ],
  folderAccess: access((context) => [join(configDir(context), 'config.toml')]),
  sandboxNote:
    'Codex runs wl outside its sandbox with the rule that wl install codex adds, or when the person approves the command.',
  guidanceFiles: ['AGENTS.override.md'],
  guidanceOverrides: ['AGENTS.override.md'],
  session: (env) => env.CODEX_THREAD_ID || null,
  environment: {
    sessionVariables: ['CODEX_THREAD_ID'],
    configVariables: ['CODEX_HOME'],
    signInVariables: ['CODEX_*', 'OPENAI_*'],
    homeFiles: { '.codex/rules/default.rules': `${RULE}\n` },
  },
  processNames: ['codex'],
  readSession: (id, context) => readSession(configDir(context), id),
  findSessions: (root, from, to, context) => findSessions(configDir(context), root, from, to),
  toolResultNote: 'Completed MCP calls with arguments and results are kept in the session rollout.',
  readToolCalls: (id, tool, since, context) => readToolCalls(configDir(context), id, tool, since),
  toolsUsed: (id, since, context) => toolsUsed(configDir(context), id, since),
  mcpServers(context) {
    const files = [join(configDir(context), 'config.toml')]
    if (context.root) files.push(join(context.root, '.codex', 'config.toml'))
    return enabledServers(files.flatMap((file) => codexServers(settingsText(file))))
  },
  hasRule(settingsText) {
    // Match the exact allowed prefix. An allow rule for one subcommand leaves other steps asking.
    const text = settingsText.replace(/^[ \t]*#.*$/gm, '')
    return /(?:^|\n)[ \t]*prefix_rule\s*\(\s*(?:pattern\s*=\s*\[\s*["']wl["']\s*,?\s*\]\s*,\s*decision\s*=\s*["']allow["']|decision\s*=\s*["']allow["']\s*,\s*pattern\s*=\s*\[\s*["']wl["']\s*,?\s*\])\s*(?:,|\))/.test(
      text,
    )
  },
}

// Only the immediate server table matters. A nested env or header table cannot name a server.
function codexServers(text: string): [string, boolean][] {
  return text.split(/^[ \t]*(?=\[)/m).flatMap((table) => {
    const name = /^\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([\w-]+))\][ \t]*(?:#.*)?$/m.exec(table)
    const server = name?.[1] ?? name?.[2] ?? name?.[3]
    return server
      ? [[server, !/^[ \t]*enabled[ \t]*=[ \t]*false(?:[ \t]*#.*)?[ \t]*$/m.test(table)]]
      : []
  })
}
