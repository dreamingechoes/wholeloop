// OpenCode separates skill and database paths, so the session reader follows the data directory.
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AdapterContext, ClientAdapter } from '../../src/install/adapter.js'
import { hasRule } from './rules.js'
import { findSessions, readSession } from './sessions.js'

const configDir = ({ env, home }: AdapterContext) =>
  env.OPENCODE_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode')
const dataDir = ({ env, home }: AdapterContext) =>
  join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'opencode')
const dbPath = (context: AdapterContext) => {
  const override = context.env.OPENCODE_DB
  if (!override) return join(dataDir(context), 'opencode.db')
  if (override === ':memory:' || isAbsolute(override)) return override
  return join(dataDir(context), override)
}
const projectRoot = ({ root }: AdapterContext) => {
  if (!root) throw new Error('Project scope needs a git repository.')
  return root
}

const RULE = '{"action":"shell","resource":"wl *","effect":"allow"}'
const settingsIn = (dir: string) => [join(dir, 'opencode.json'), join(dir, 'opencode.jsonc')]
const customSettings = ({ env, cwd, root }: AdapterContext): string | null => {
  const file = env.OPENCODE_CONFIG
  if (!file) return null
  if (isAbsolute(file)) return file
  const from = cwd ?? root
  return from ? resolve(from, file) : null
}

function projectSettings(context: AdapterContext): string[] {
  const root = projectRoot(context)
  const dirs = [root]
  const cwd = context.cwd
  if (cwd) {
    const path = relative(root, cwd)
    if (path && path !== '..' && !path.startsWith(`..${sep}`)) {
      for (let dir = join(root, path); dir !== root; dir = dirname(dir)) dirs.push(dir)
    }
  }
  return [...dirs.flatMap(settingsIn), ...dirs.flatMap((dir) => settingsIn(join(dir, '.opencode')))]
}

export const opencode: ClientAdapter = {
  id: 'opencode',
  label: 'OpenCode',
  // A person loads a skill by mentioning it in the prompt, with the argument text after it.
  invoke: (skill, args) => `@${skill}${args ? ` ${args}` : ''}`,
  skillsDir: (scope, context) =>
    join(scope === 'user' ? configDir(context) : join(projectRoot(context), '.opencode'), 'skills'),
  settingsFile: (scope, context) =>
    scope === 'user'
      ? (customSettings(context) ?? join(configDir(context), 'opencode.json'))
      : join(projectRoot(context), 'opencode.json'),
  settingsFiles: (scope, context) =>
    scope === 'user' ? settingsIn(configDir(context)) : projectSettings(context),
  rule: RULE,
  ruleSnippet: `{ "permissions": [${RULE}] }`,
  installNotes: [
    'OpenCode has no sandbox: its shell tool runs with your user permissions and network, so',
    '  the rule covers plain wl calls. Commands run inside wl inherit that authority.',
    '  When the client runs a separate command printed by wl, it needs its own shell allow',
    '  rule or approval. See adapters/opencode/README.md.',
  ],
  guidanceFiles: ['CLAUDE.md'],
  session: (env) => env.OPENCODE_SESSION_ID || null,
  environment: {
    sessionVariables: ['OPENCODE_SESSION_ID'],
    configVariables: [
      'OPENCODE_CONFIG_DIR',
      'OPENCODE_CONFIG',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME',
      'OPENCODE_DB',
    ],
  },
  processNames: ['opencode'],
  readSession: (id, context) => readSession(dbPath(context), id),
  findSessions: (root, from, to, context) => findSessions(dbPath(context), root, from, to),
  hasRule,
}
