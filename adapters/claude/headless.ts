// A printed turn retains the session that recorded its commands and any permission refusals.
import { existsSync, realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ClientProblem, HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import { askProgram } from '../../src/shared/ask-program.js'
import {
  fileCommands,
  inspectsFile,
  message,
  object,
  records,
  refusedCommand,
  string,
} from '../headless.js'
import { problemOfStatus, problemOfText, untilOf } from '../problem.js'
import { serverFile } from './servers.js'

/**
 * One slash anchors a rule at the settings, so an absolute path takes two. The rest is a pattern:
 * the brackets of a route folder are part of its name, and only a final /** is ours.
 */
const rule = (tool: string, path: string) =>
  `${tool}(/${path.replace(/[\\*?[\]]/g, '\\$&').replace(/\/\\\*\\\*$/, '/**')})`

/**
 * An allow rule needs both the path as asked and the file it leads to. Only the checkout is
 * resolved: following a link inside it would open a folder that the policy never named.
 */
function bothEnds(path: string, cwd: string | undefined): string[] {
  const inside = cwd && relative(cwd, path)
  if (!cwd || inside === undefined || inside.startsWith('..') || !existsSync(cwd)) return [path]
  return [...new Set([path, join(realpathSync(cwd), inside)])]
}

/** The client writes every other character of a name as an underscore. */
const toolName = (server: string, tool: string) =>
  `mcp__${server.replace(/[^\w-]/g, '_')}__${tool.replace(/[^\w-]/g, '_')}`

/** What the client gives to a model that it does not know. Said here, it is the same for every model. */
const LONGEST_ANSWER = 32_000

/** Nothing listens there. A question about the connections must not reach the person's account. */
const NOWHERE = 'http://127.0.0.1:9'

/** The names that the client gives to the errors that no task can avoid. */
const CODES: Record<string, ClientProblem['kind']> = {
  authentication_failed: 'sign-in',
  oauth_org_not_allowed: 'sign-in',
  cloud_credential_error: 'sign-in',
  account_on_hold: 'sign-in',
  billing_error: 'limit',
  rate_limit: 'limit',
  overloaded: 'service',
  server_error: 'service',
}

export const headless: HeadlessClient = {
  hosts: ['api.anthropic.com'],
  signIn: {
    args: ['auth', 'status', '--json'],
    read(output) {
      const found = /"loggedIn":\s*(true|false)/.exec(output)?.[1]
      return found ? (found === 'true' ? 'signed in' : 'signed out') : 'unknown'
    },
  },
  async reach(tool, context, limit) {
    const found = serverFile(tool.server, context)
    if (typeof found === 'string') return { state: found }
    const use = { ...tool, server: found.name, others: [], file: found.file }
    const { args } = headless.start({ prompt: 'Answer ready.', writes: [], tool: use })
    const env: NodeJS.ProcessEnv = { ...context.env, ANTHROPIC_BASE_URL: NOWHERE }
    // With one of these it would ignore the address above and ask another service.
    for (const key of Object.keys(env)) if (/^CLAUDE_CODE_USE_/.test(key)) delete env[key]
    const state = await askProgram('claude', {
      args: [...args, '--no-session-persistence'],
      cwd: context.cwd ?? context.root ?? context.home,
      env,
      limit,
      read(output) {
        const start = [...records(output)].find(({ subtype }) => subtype === 'init')
        if (!start) return undefined
        const servers = Array.isArray(start.mcp_servers) ? start.mcp_servers.map(object) : []
        const status = servers.find((server) => server?.name === found.name)?.status
        if (status === 'needs-auth') return 'sign-in' as const
        if (status !== 'connected') return 'failed' as const
        const tools = Array.isArray(start.tools) ? start.tools : []
        return tools.includes(toolName(found.name, tool.tool)) ? 'ready' : 'no-tool'
      },
    })
    return state === 'ready' ? { state, use } : { state: state ?? 'failed' }
  },
  start({ prompt, session, model, writes, skills = [], readDirs = [], cwd, tool, pages }) {
    return {
      args: [
        '-p',
        prompt,
        '--verbose',
        '--output-format',
        'stream-json',
        '--strict-mcp-config',
        '--mcp-config',
        // The person's own file, by its path. Their settings stay out, because a rule there could
        // allow another tool: without them, everything that is not named below is refused.
        tool?.file ?? '{"mcpServers":{}}',
        '--setting-sources',
        writes ? '' : 'project,local',
        '--permission-prompts',
        'none',
        '--permission-mode',
        writes ? 'default' : 'acceptEdits',
        ...(writes
          ? [
              '--tools',
              pages ? 'WebSearch,WebFetch,Bash' : 'Read,Glob,Grep,Edit,Write,Skill,Bash',
              '--allowedTools',
              [
                'Bash(wl:*)',
                ...(pages ? ['WebSearch', 'WebFetch'] : []),
                ...(tool ? [toolName(tool.server, tool.tool)] : []),
                ...skills.map((name) => `Skill(${name})`),
                ...readDirs.map((path) => rule('Read', `${path}/**`)),
                // Edit covers every tool that changes a file; the client ignores Write(<path>).
                ...writes.flatMap((path) => bothEnds(path, cwd)).map((path) => rule('Edit', path)),
              ].join(','),
            ]
          : []),
        ...(model ? ['--model', model] : []),
        ...(session ? ['--resume', session] : []),
      ],
      env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(LONGEST_ANSWER) },
    }
  },
  problem(error, output) {
    let until: { until?: string } = {}
    let named: ClientProblem | undefined
    for (const event of records(output)) {
      const limit = object(event.rate_limit_info)
      if (event.type === 'rate_limit_event' && limit?.status === 'rejected')
        // In seconds, and absent when only buying more would help.
        until = typeof limit.resetsAt === 'number' ? untilOf(limit.resetsAt * 1000) : {}
      const code = event.type === 'assistant' ? string(event.error) : undefined
      if (code) named = CODES[code] ? { kind: CODES[code] } : undefined
      if (event.type === 'result' && typeof event.api_error_status === 'number')
        named ??= problemOfStatus(event.api_error_status)
    }
    const found = named ?? problemOfText(error)
    return found?.kind === 'limit' ? { ...found, ...until } : found
  },
  longestAnswer: LONGEST_ANSWER,
  silence: {
    // It prints each message when it is complete. In 268 recorded turns the longest wait was 41 seconds.
    minutes: 15,
    working(line) {
      const work = { opens: [] as string[], closes: [] as string[] }
      for (const event of records(line)) {
        const content = object(event.message)?.content
        for (const value of Array.isArray(content) ? content : []) {
          const block = object(value)
          if (block?.type === 'tool_use') work.opens.push(string(block.id) ?? '')
          if (block?.type === 'tool_result') work.closes.push(string(block.tool_use_id) ?? '')
        }
      }
      return work
    },
  },
  trace(output, context) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.session_id)
      const content = object(event.message)?.content
      if (event.type === 'assistant' && Array.isArray(content)) {
        for (const value of content) {
          const block = object(value)
          const command = string(object(block?.input)?.command)
          if (
            block?.type === 'tool_use' &&
            (block.name === 'Read' || (block.name === 'Bash' && command && inspectsFile(command)))
          )
            report.inspectedFile = true
          if (block?.type === 'tool_use' && block.name === 'Bash' && command)
            report.commands.push({ command, refused: false })
        }
      }
      if (event.type === 'result' && Array.isArray(event.permission_denials)) {
        report.inspectedFile ??= false
        for (const denial of event.permission_denials) {
          const input = object(denial)?.tool_input
          const command = string(object(input)?.command)
          const tool = string(object(denial)?.tool_name) ?? 'tool'
          const call = [...report.commands].reverse().find((item) => item.command === command)
          if (call && command) {
            call.refused = true
            call.command = refusedCommand(command, context)
          } else {
            const paths = fileCommands(tool.toLowerCase(), input, context)
            if (command)
              report.commands.push({ command: refusedCommand(command, context), refused: true })
            else
              report.commands.push(...(paths.length ? paths : [{ command: tool, refused: true }]))
          }
        }
      }
      if (event.type === 'result' && event.is_error !== true)
        report.message = string(event.result)?.trim() || report.message
      if (event.type === 'result' && event.is_error === true)
        report.error =
          (Array.isArray(event.errors) && event.errors.map(message).filter(Boolean).join('\n')) ||
          message(event.result) ||
          'client result error'
    }
    return report
  },
}
