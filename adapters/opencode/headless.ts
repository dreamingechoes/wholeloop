// Standalone turns remain resumable without sharing the interactive program's server.
import { dirname, join, relative } from 'node:path'
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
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
} from '../headless.js'
import { problemOfStatus, problemOfText } from '../problem.js'

const toolName = (server: string, tool: string) => `${server}_${tool}`.replace(/[^\w-]/g, '_')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** What its private server says of each connection, once none of them is still being made. */
async function connections(url: string, password: string, until: number) {
  const headers = {
    authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`,
  }
  for (;;) {
    const answer = object(await (await fetch(`${url}/api/mcp`, { headers })).json())
    const servers = Array.isArray(answer?.data) ? answer.data.map(object) : []
    const states = servers.map((server) => ({
      name: string(server?.name) ?? '',
      status: string(object(server?.status)?.status),
    }))
    // The first answers are empty or unfinished, because the connections start with the question.
    const settled =
      states.length && !states.some(({ status }) => /pending|connecting/.test(status ?? 'pending'))
    if (settled || Date.now() > until) return states
    await wait(150)
  }
}

export const headless: HeadlessClient = {
  hosts: ['opencode.ai'],
  signIn: {
    args: ['auth', 'list', '--format', 'json'],
    // An empty list says nothing: a model of this machine needs no account.
    read: (output) => (/"connections":\s*\[\s*\{/.test(output) ? 'signed in' : 'unknown'),
  },
  async reach(tool, context, limit) {
    const until = Date.now() + limit * 0.8
    const states = await askProgram('opencode', {
      // One of its own, so the program that the person has open is not asked or restarted.
      args: ['serve', '--port', '0', '--hostname', '127.0.0.1'],
      cwd: context.cwd ?? context.root ?? context.home,
      env: context.env,
      limit,
      read(output) {
        const url = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0]
        const password = /password (\S+)\s/.exec(output)?.[1]
        return url && password ? connections(url, password, until) : undefined
      },
    })
    if (!states) return { state: 'failed' }
    const wanted = toolName(tool.server, tool.tool).toLowerCase()
    const found = states.find(({ name }) => toolName(name, tool.tool).toLowerCase() === wanted)
    if (!found) return { state: 'missing' }
    if (found.status === 'needs_auth' || found.status === 'needs_client_registration')
      return { state: 'sign-in' }
    if (found.status === 'disabled') return { state: 'elsewhere' }
    if (found.status !== 'connected') return { state: 'failed' }
    return {
      state: 'ready',
      use: { server: found.name, tool: tool.tool, others: [] },
      unlisted: true,
    }
  },
  start({
    prompt,
    session,
    model,
    writes,
    reads = [],
    readDirs = [],
    cwd,
    skills = [],
    tool,
    pages,
  }) {
    const editable = writes?.map((path) =>
      cwd && !relative(cwd, path).startsWith('../') ? relative(cwd, path) : path,
    )
    return {
      args: [
        'run',
        '--standalone',
        '--format',
        'json',
        ...(model ? ['--model', model] : []),
        ...(session ? ['--session', session] : []),
        '--',
        prompt,
      ],
      ...(writes
        ? {
            env: {
              OPENCODE_CONFIG_CONTENT: JSON.stringify({
                permissions: [
                  // Internal paths are matched relative to the location. External paths keep
                  // their canonical name and also need approval for their directory boundary.
                  { action: '*', resource: '*', effect: 'deny' },
                  ...(pages
                    ? ['websearch', 'webfetch', 'question']
                    : ['read', 'glob', 'grep', 'question']
                  ).map((action) => ({
                    action,
                    resource: '*',
                    effect: 'allow',
                  })),
                  ...skills.map((resource) => ({ action: 'skill', resource, effect: 'allow' })),
                  { action: 'shell', resource: 'wl *', effect: 'allow' },
                  // The only tool of a server that passes the first rule.
                  ...(tool
                    ? [{ action: toolName(tool.server, tool.tool), resource: '*', effect: 'allow' }]
                    : []),
                  ...[
                    ...new Set(
                      [...reads, ...writes]
                        .filter((path) => cwd && relative(cwd, path).startsWith('../'))
                        .map(dirname),
                    ),
                  ].map((path) => ({
                    action: 'external_directory',
                    resource: join(path, '*'),
                    effect: 'allow',
                  })),
                  // A skill names its references by their installed path, outside the worktree.
                  ...readDirs
                    .filter((path) => cwd && relative(cwd, path).startsWith('../'))
                    .map((path) => ({
                      action: 'external_directory',
                      resource: join(path, '*'),
                      effect: 'allow',
                    })),
                  ...(editable ?? []).map((resource) => ({
                    action: 'edit',
                    resource,
                    effect: 'allow',
                  })),
                  ...['.git', '.git/*'].map((resource) => ({
                    action: 'edit',
                    resource,
                    effect: 'deny',
                  })),
                ],
              }),
            },
          }
        : {}),
    }
  },
  problem(error, output) {
    // The status of the provider is there even when its words are its own.
    for (const event of records(output)) {
      const failure = event.type === 'error' ? object(event.error) : undefined
      const status = object(failure?.data)?.statusCode
      const found =
        problemOfText(string(failure?.name)?.replace(/([a-z])([A-Z])/g, '$1 $2') ?? '') ??
        problemOfStatus(typeof status === 'number' ? status : undefined)
      if (found) return found
    }
    return problemOfText(error)
  },
  trace(output, context) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.sessionID ?? event.sessionId ?? event.session_id)
      const part = object(event.part)
      if (event.type === 'text') report.message = string(part?.text)?.trim() || report.message
      const state = object(part?.state)
      const command = string(object(state?.input)?.command)
      if (event.type === 'step_finish') report.inspectedFile ??= false
      if (
        state?.status === 'completed' &&
        (part?.tool === 'read' || (command && inspectsFile(command)))
      )
        report.inspectedFile = true
      const refused = state?.status === 'error' && permissionRefused(state.error)
      if (command)
        report.commands.push({
          command: refused ? refusedCommand(command, context) : command,
          refused,
        })
      else if (refused) {
        const tool = string(part?.tool) ?? 'tool'
        const paths = fileCommands(tool, state.input, context)
        report.commands.push(...(paths.length ? paths : [{ command: tool, refused: true }]))
      }
      if (event.type === 'error')
        report.error = message(event.error) ?? string(object(event.error)?.name) ?? 'client error'
    }
    return report
  },
}
