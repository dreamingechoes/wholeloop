// Exec emits the thread identifier and process failures on its JSON stream.
import type { HeadlessClient, HeadlessTrace, TurnTool } from '../../src/install/adapter.js'
import { askProgram } from '../../src/shared/ask-program.js'
import {
  fileCommands,
  inspectsFile,
  message,
  object,
  permissionRefused,
  records,
  refusedCommand,
  string,
  tracePath,
} from '../headless.js'
import { problemOfText, untilOf } from '../problem.js'

/** The client reads a dot in a key as another level, so a name with one cannot be turned off. */
const PLAIN = /^[\w-]+$/
/** Servers that come with an account or a plugin have no table of their own to turn off. */
const NO_EXTRAS = ['-c', 'features.apps=false', '-c', 'features.plugins=false']

// A final search can miss after printing source. A missing status or a
// sandbox failure is ambiguous, so keep the stricter rule for those traces.
function commandRefused(item: Record<string, unknown> | undefined) {
  if (item?.exit_code === 0) return false
  if (permissionRefused(item?.error)) return true
  const output = string(item?.aggregated_output)?.trim() ?? ''
  if (item?.exit_code !== 1) return permissionRefused(output)
  return /^(?:permission denied|access denied|rejected by user|user rejected|.*: permission denied)|blocked by policy|sandboxdenied|denied by policy/im.test(
    output,
  )
}

const onlyTool = ({ server, tool, others }: TurnTool) => [
  ...NO_EXTRAS,
  ...[
    `mcp_servers.${server}.enabled_tools=[${JSON.stringify(tool)}]`,
    // Nobody is there to approve the call, and the client cancels one that still has to ask.
    `mcp_servers.${server}.tools.${tool}.approval_mode="approve"`,
    ...others.map((name) => `mcp_servers.${name}.enabled=false`),
  ].flatMap((value) => ['-c', value]),
]

const same = (one: string, other: string) =>
  one.toLowerCase().replace(/[^a-z0-9]+/g, '_') === other.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** Its message has the moment in the time of this machine, and leaves the day out when it is today. */
function resetIn(text: string, now = new Date()) {
  const [, day, year, clock] =
    /try again at (?:([A-Z][a-z]{2} \d{1,2})(?:st|nd|rd|th)?, (\d{4}) )?(\d{1,2}:\d{2} [AP]M)/i.exec(
      text,
    ) ?? []
  if (!clock) return {}
  const date = day
    ? `${day}, ${year}`
    : now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return untilOf(Date.parse(`${date} ${clock}`), now.getTime())
}

export const headless: HeadlessClient = {
  hosts: ['api.openai.com'],
  // Its sandbox needs a namespace of its own, which a container does not give.
  insideSandbox: (args) =>
    args.map((arg, index) => (args[index - 1] === '--sandbox' ? 'danger-full-access' : arg)),
  signIn: {
    args: ['login', 'status'],
    read: (output) =>
      /^Not logged in/m.test(output)
        ? 'signed out'
        : /^Logged in/m.test(output)
          ? 'signed in'
          : 'unknown',
  },
  async reach(tool, context, limit) {
    const ask = (id: number, method: string, params: object) =>
      JSON.stringify({ id, method, params })
    const servers = await askProgram('codex', {
      args: [...NO_EXTRAS, 'app-server'],
      cwd: context.cwd ?? context.root ?? context.home,
      env: context.env,
      limit,
      input: `${[
        ask(1, 'initialize', { clientInfo: { name: 'wl', version: '1' } }),
        '{"method":"initialized"}',
        ask(2, 'mcpServerStatus/list', { limit: 200 }),
      ].join('\n')}\n`,
      read(output) {
        const data = object([...records(output)].find(({ id }) => id === 2)?.result)?.data
        return Array.isArray(data) ? data.map(object) : undefined
      },
    })
    if (!servers) return { state: 'failed' }
    const found = servers.find((server) => same(string(server?.name) ?? '', tool.server))
    const name = string(found?.name)
    if (!found || !name) return { state: 'missing' }
    const others = servers.flatMap((server) =>
      typeof server?.name === 'string' && server.name !== name ? [server.name] : [],
    )
    // It cannot be limited to one tool, so it gets none.
    if (![name, tool.tool, ...others].every((value) => PLAIN.test(value)))
      return { state: 'elsewhere' }
    if (found.authStatus === 'notLoggedIn') return { state: 'sign-in' }
    if (found.toolsError) return { state: 'failed' }
    if (!Object.hasOwn(object(found.tools) ?? {}, tool.tool)) return { state: 'no-tool' }
    return { state: 'ready', use: { server: name, tool: tool.tool, others } }
  },
  start({ prompt, session, model, pages, tool }) {
    const options = ['--json', ...(model ? ['--model', model] : [])]
    return {
      args: [
        '--ask-for-approval',
        'never',
        '--sandbox',
        'workspace-write',
        '-c',
        'sandbox_workspace_write.network_access=false',
        '-c',
        // The person's own session may write in the folder of every repository. A turn may not.
        'sandbox_workspace_write.writable_roots=[]',
        // The model's own web search runs outside the sandbox, so its network rule does not stop it.
        ...(pages === undefined ? [] : ['-c', `web_search="${pages ? 'live' : 'disabled'}"`]),
        ...(tool ? onlyTool(tool) : []),
        'exec',
        ...(session ? ['resume', ...options, session] : options),
        '--',
        prompt,
      ],
    }
  },
  problem(error) {
    const found = problemOfText(error)
    return found?.kind === 'limit' ? { ...found, ...resetIn(error) } : found
  },
  silence: {
    // It prints each item when it begins and when it ends. In 84 recorded turns the longest wait was 80 seconds.
    minutes: 15,
    working(line) {
      const work = { opens: [] as string[], closes: [] as string[] }
      for (const event of records(line)) {
        const id = string(object(event.item)?.id)
        if (id && event.type === 'item.started') work.opens.push(id)
        if (id && event.type === 'item.completed') work.closes.push(id)
      }
      return work
    },
  },
  trace(output, context) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.thread_id)
      const item = object(event.item)
      if (event.type === 'turn.completed') report.inspectedFile ??= false
      const command = string(item?.command)
      if (
        event.type === 'item.completed' &&
        item?.exit_code === 0 &&
        command &&
        inspectsFile(command)
      )
        report.inspectedFile = true
      if (event.type === 'item.completed' && item?.type === 'agent_message')
        report.message = string(item.text)?.trim() || report.message
      if (event.type === 'item.completed' && command) {
        const refused = commandRefused(item)
        report.commands.push({
          command: refused ? refusedCommand(command, context) : command,
          refused,
        })
      } else if (event.type === 'item.completed' && permissionRefused(item?.error)) {
        if (item?.type === 'file_change' && Array.isArray(item.changes)) {
          for (const change of item.changes) {
            const path = string(object(change)?.path)
            if (path)
              report.commands.push({ command: `edit ${tracePath(path, context)}`, refused: true })
          }
        } else {
          const tool = string(item?.tool) ?? 'tool'
          report.commands.push(...fileCommands(tool, item?.arguments, context))
        }
      }
      if (event.type === 'error' || event.type === 'turn.failed')
        report.error = message(event.error ?? event.message) ?? 'client error'
    }
    return report
  },
}
