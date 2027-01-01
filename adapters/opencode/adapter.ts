// OpenCode separates skill and database paths, so the session reader follows the data directory.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AdapterContext, ClientAdapter } from '../../src/install/adapter.js'
import { enabledServers, settingsText } from '../mcp-settings.js'
import { access } from './access.js'
import { headless } from './headless.js'
import { hasRule, otherShellEffect, parseSettings } from './rules.js'
import {
  canReadStore,
  findSessions,
  readElsewhere,
  readSession,
  readToolCalls,
  toolNames,
} from './sessions.js'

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
// OpenCode allows every shell command by default, so without this rule nothing else would ask.
// It comes first: for a wl call, the later wl rule wins (#246).
const ASK_RULE = '{"action":"shell","resource":"*","effect":"ask"}'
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
  headless,
  label: 'OpenCode',
  experimental: true,
  // A person loads a skill by mentioning it in the prompt, with the argument text after it.
  invoke: (skill, args) => `@${skill}${args ? ` ${args}` : ''}`,
  skillsDir: (scope, context) =>
    join(scope === 'user' ? configDir(context) : join(projectRoot(context), '.opencode'), 'skills'),
  extraSkillDirs: (context) => [
    join(context.home, '.agents', 'skills'),
    join(context.home, '.claude', 'skills'),
    ...(context.root
      ? [join(context.root, '.agents', 'skills'), join(context.root, '.claude', 'skills')]
      : []),
  ],
  settingsFile: (scope, context) =>
    scope === 'user'
      ? (customSettings(context) ?? join(configDir(context), 'opencode.json'))
      : join(projectRoot(context), 'opencode.json'),
  settingsFiles: (scope, context) =>
    scope === 'user' ? settingsIn(configDir(context)) : projectSettings(context),
  rule: RULE,
  ruleSnippet: `{ "permissions": [${ASK_RULE}, ${RULE}] }`,
  installNotes: [
    'OpenCode runs every shell command without asking unless a rule says otherwise: the first',
    '  rule makes other commands ask, and the second allows plain wl calls.',
    'OpenCode has no sandbox: its shell tool runs with your user permissions and network, so',
    '  the rule covers plain wl calls. Commands run inside wl inherit that authority.',
    '  When the client runs a separate command printed by wl, it needs its own shell allow',
    '  rule or approval. See adapters/opencode/README.md.',
  ],
  folderAccess: access((context) => {
    const custom = customSettings(context)
    return [...(custom ? [custom] : []), ...settingsIn(configDir(context))]
  }),
  guidanceFiles: ['CLAUDE.md'],
  session: (env) => env.OPENCODE_SESSION_ID || null,
  environment: {
    sessionVariables: ['OPENCODE_SESSION_ID'],
    configVariables: [
      'OPENCODE_CONFIG_DIR',
      'OPENCODE_CONFIG',
      'OPENCODE_CONFIG_CONTENT',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME',
      'OPENCODE_DB',
    ],
    // It works with many services, and reads the key of each one from its usual name.
    signInVariables: [
      ...['OPENCODE_*', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY'],
      ...['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GROQ_API_KEY', 'MISTRAL_API_KEY'],
      ...['XAI_API_KEY', 'DEEPSEEK_API_KEY'],
    ],
  },
  processNames: ['opencode'],
  readSession: (id, context) =>
    (context.elsewhere ? readElsewhere : readSession)(dbPath(context), id),
  canReadStore: (context) => canReadStore(dbPath(context)),
  doctorFindings: (context) => [otherShellFinding(context), SERVICE_FINDING],
  findSessions: (root, from, to, context) => findSessions(dbPath(context), root, from, to),
  mcpServers(context) {
    return enabledServers([...mcpSettings(context)].map(([name, server]) => [name, server.enabled]))
  },
  toolResultNote:
    'Direct MCP calls keep their results. Code Mode keeps program output, so use codemode: false for a bound server or declare the value as the person.',
  readToolCalls(id, tool, since, context) {
    const [server, method] = tool.split('.')
    const name = `${server}_${method}`
    const configured = mcpSettings(context)
    const candidates = [...configured].filter(
      ([key, value]) => value.enabled && name.startsWith(`${key}_`),
    )
    if (candidates.length > 1) return null
    if (server && configured.get(server)?.codeMode) return null
    return readToolCalls(dbPath(context), id, name, since)
  },
  toolsUsed(id, since, context) {
    const used = toolNames(dbPath(context), id, since)
    if (!used) return null
    const servers = [...mcpSettings(context)]
    const calls = used.flatMap(({ name, failed }) => {
      if (name === 'webfetch' || name === 'websearch') return [{ tool: 'web', failed }]
      // The client joins both names with a line, and a server can have one in its own.
      const [server] = servers
        .map(([key]) => key)
        .filter((key) => name.startsWith(`${key}_`))
        .sort((a, b) => b.length - a.length)
      return server ? [{ tool: `${server}.${name.slice(server.length + 1)}`, failed }] : []
    })
    // Code Mode records its program and not the calls inside it.
    const programs = used.some(({ name }) => name === 'execute')
    return {
      calls,
      hidden: programs ? servers.flatMap(([key, { codeMode }]) => (codeMode ? [key] : [])) : [],
    }
  },
  hasRule,
}

/** The effect other shell commands get, user files first and project files after, the last winning. */
function otherShellFinding(context: AdapterContext) {
  const files = [
    ...settingsIn(configDir(context)),
    ...(customSettings(context) ? [customSettings(context) as string] : []),
    ...(context.root ? projectSettings(context) : []),
  ]
  let found: { effect: string; file: string } | null = null
  for (const file of files) {
    if (!existsSync(file)) continue
    const effect = otherShellEffect(readFileSync(file, 'utf8'))
    if (effect) found = { effect, file }
  }
  const asks = found !== null && found.effect !== 'allow'
  return {
    name: 'other shell commands',
    ok: asks,
    detail: asks
      ? `${found?.effect === 'deny' ? 'refused' : 'ask'} (${found?.file})`
      : `run without asking; add ${ASK_RULE} before the wl rule in ${opencode.settingsFile('user', context)}`,
  }
}

// Checked on OpenCode 2.3: see adapters/opencode/README.md.
const SERVICE_FINDING = {
  name: 'background service',
  ok: true,
  detail:
    'A running OpenCode service keeps the configuration it read at start. After changing permissions, restart it, or run opencode run --standalone.',
}

function mcpSettings(context: AdapterContext) {
  const custom = customSettings(context)
  const files = [
    ...settingsIn(configDir(context)),
    ...(custom ? [custom] : []),
    ...(context.root ? projectSettings(context) : []),
  ]
  return new Map(
    [...files.map(settingsText), context.env.OPENCODE_CONFIG_CONTENT ?? ''].flatMap(
      opencodeServers,
    ),
  )
}

function opencodeServers(text: string): [string, { enabled: boolean; codeMode: boolean }][] {
  try {
    const mcp = parseSettings(text)?.mcp
    const servers: Record<
      string,
      { enabled?: boolean; disabled?: boolean; codemode?: boolean } | null
    > = mcp?.servers ?? mcp ?? {}
    return Object.entries(servers).map(([name, server]) => [
      name,
      {
        enabled: Boolean(server && server.enabled !== false && server.disabled !== true),
        codeMode: Boolean(mcp?.servers && server && server.codemode !== false),
      },
    ])
  } catch {
    return []
  }
}
