// Which servers the client declares, and in which file. wl gives a turn the path of one file, so it
// never copies a value of it (#525).
import { join } from 'node:path'
import type { AdapterContext } from '../../src/install/adapter.js'
import { enabledServers, jsonSettings } from '../mcp-settings.js'

/** Where the client keeps its settings, which the person can move with a variable. */
export function claudeConfigDir({ env, home }: AdapterContext) {
  return env.CLAUDE_CONFIG_DIR || join(home, '.claude')
}

function declared(context: AdapterContext) {
  const userFile = join(
    context.env.CLAUDE_CONFIG_DIR ? claudeConfigDir(context) : context.home,
    '.claude.json',
  )
  const user = jsonSettings(userFile)
  const projectFile = context.root ? join(context.root, '.mcp.json') : null
  const project = projectFile ? jsonSettings(projectFile) : null
  const saved = context.root ? user?.projects?.[context.root] : null
  const names = (servers: unknown) => Object.keys(servers ?? {})
  return {
    disabled: Array.isArray(saved?.disabledMcpServers)
      ? (saved.disabledMcpServers as string[])
      : [],
    // The nearest one first, as the client chooses between two with the same name.
    places: [
      { file: null, names: names(saved?.mcpServers) },
      { file: projectFile, names: names(project?.mcpServers) },
      { file: userFile, names: names(user?.mcpServers) },
    ],
  }
}

/** The servers that a turn could use here. Only their names leave this file. */
export function serverNames(context: AdapterContext): string[] {
  const { disabled, places } = declared(context)
  return enabledServers(
    places.flatMap(({ names }) =>
      names.map((name): [string, boolean] => [name, !disabled.includes(name)]),
    ),
  )
}

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** Where a turn finds a server, or why it cannot. */
export function serverFile(
  server: string,
  context: AdapterContext,
): { name: string; file: string } | 'missing' | 'elsewhere' {
  const { disabled, places } = declared(context)
  for (const { file, names } of places) {
    const name = names.find((one) => key(one) === key(server))
    if (!name) continue
    // The private servers of one project are written among everything else, not in a file of theirs.
    return file && !disabled.includes(name) ? { name, file } : 'elsewhere'
  }
  return 'missing'
}
