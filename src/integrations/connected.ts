// Whether a client has the server of a bound tool in its settings, said before anybody relies on it. A
// client can also reach servers that its files do not name, so this warns and never decides.
import { homedir } from 'node:os'
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../agent/session.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import type { MetricDefinition } from '../state/events.js'

/** One tool has another spelling in each client: server.tool, server__tool or server_tool. */
export const toolKey = (tool: string) => tool.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** The server of a bound tool, in the form in which it is compared. */
export const serverOf = (tool: string) => toolKey(tool.split('.')[0] ?? '')

/** What an adapter needs to look at the settings of its client. */
export const contextOf = (env: NodeJS.ProcessEnv, root: string): AdapterContext => ({
  env,
  home: env.HOME || homedir(),
  root,
})

/** Undefined for a client that does not say which servers it has. */
export const hasServer = (
  adapter: ClientAdapter | undefined,
  tool: string,
  context: AdapterContext,
): boolean | undefined =>
  adapter?.mcpServers?.(context).some((name) => toolKey(name) === serverOf(tool))

/** Each metric whose tool this client does not have, or any client when none is running this. */
export function unconnectedMetrics(
  definitions: readonly MetricDefinition[],
  env: NodeJS.ProcessEnv,
  root: string,
): string[] {
  const session = detectSession(env)
  const context = contextOf(env, root)
  const all = Object.values(ADAPTERS)
  return definitions.flatMap(({ metric, binding }) => {
    if (binding.channel !== 'client-tool') return []
    const tool = binding.source
    const others = all.filter((adapter) => hasServer(adapter, tool, context))
    const own = session ? ADAPTERS[session.client] : undefined
    const here = own ? hasServer(own, tool, context) : others.length > 0
    if (here !== false) return []
    const where = own
      ? `${own.label} does not have it in its settings${others.length ? `, and ${others.map(({ label }) => label).join(' and ')} does` : ''}`
      : 'no client has it in its settings'
    return [
      `${metric} is read by the tool ${tool}: ${where}. Connect it, or bind metric.${metric} to something else.`,
    ]
  })
}
