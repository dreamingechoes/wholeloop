// Exec emits the thread identifier and process failures on its JSON stream.
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import {
  fileCommands,
  message,
  object,
  permissionRefused,
  records,
  refusedCommand,
  string,
  tracePath,
} from '../headless.js'

export const headless: HeadlessClient = {
  start({ prompt, session, model }) {
    const options = ['--json', ...(model ? ['--model', model] : [])]
    return {
      args: [
        '--ask-for-approval',
        'never',
        '--sandbox',
        'workspace-write',
        '-c',
        'sandbox_workspace_write.network_access=false',
        'exec',
        ...(session ? ['resume', ...options, session] : options),
        '--',
        prompt,
      ],
    }
  },
  trace(output, context) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.thread_id)
      const item = object(event.item)
      const command = string(item?.command)
      if (event.type === 'item.completed' && item?.type === 'agent_message')
        report.message = string(item.text)?.trim() || report.message
      if (event.type === 'item.completed' && command) {
        const refused = permissionRefused(item?.aggregated_output)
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
          for (const command of fileCommands(tool, item?.arguments, context))
            report.commands.push({ command, refused: true })
        }
      }
      if (event.type === 'error' || event.type === 'turn.failed')
        report.error = message(event.error ?? event.message) ?? 'client error'
    }
    return report
  },
}
