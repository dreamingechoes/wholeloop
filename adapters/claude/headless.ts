// A printed turn retains the session that recorded its commands and any permission refusals.
import { existsSync, realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import { fileCommands, message, object, records, refusedCommand, string } from '../headless.js'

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

export const headless: HeadlessClient = {
  start({ prompt, session, model, writes, skills = [], readDirs = [], cwd }) {
    return {
      args: [
        '-p',
        prompt,
        '--verbose',
        '--output-format',
        'stream-json',
        '--strict-mcp-config',
        '--mcp-config',
        '{"mcpServers":{}}',
        '--setting-sources',
        writes ? '' : 'project,local',
        '--permission-prompts',
        'none',
        '--permission-mode',
        writes ? 'default' : 'acceptEdits',
        ...(writes
          ? [
              '--tools',
              'Read,Glob,Grep,Edit,Write,Skill,Bash',
              '--allowedTools',
              [
                'Bash(wl:*)',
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
    }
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
          if (block?.type === 'tool_use' && block.name === 'Bash' && command)
            report.commands.push({ command, refused: false })
        }
      }
      if (event.type === 'result' && Array.isArray(event.permission_denials)) {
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
