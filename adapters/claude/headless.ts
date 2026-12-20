// A printed turn retains the session that recorded its commands and any permission refusals.
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import { message, object, records, string } from '../headless.js'

export const headless: HeadlessClient = {
  start({ prompt, session, model, writes, skills = [], readDirs = [] }) {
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
                // Read patterns need a double leading slash for absolute paths.
                ...readDirs.map((path) => `Read(/${path}/**)`),
                ...writes.flatMap((path) => [`Edit(${path})`, `Write(${path})`]),
              ].join(','),
            ]
          : []),
        ...(model ? ['--model', model] : []),
        ...(session ? ['--resume', session] : []),
      ],
    }
  },
  trace(output) {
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
          const command = string(object(object(denial)?.tool_input)?.command)
          const call = [...report.commands].reverse().find((item) => item.command === command)
          if (call) call.refused = true
          else
            report.commands.push({
              command: string(object(denial)?.tool_name) ?? 'tool',
              refused: true,
            })
        }
      }
      if (event.type === 'result' && event.is_error === true)
        report.error =
          (Array.isArray(event.errors) && event.errors.map(message).filter(Boolean).join('\n')) ||
          message(event.result) ||
          'client result error'
    }
    return report
  },
}
