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
  start({ prompt, session, model, pages }) {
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
        ...(pages === false ? ['-c', 'web_search="disabled"'] : []),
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
          report.commands.push(...fileCommands(tool, item?.arguments, context))
        }
      }
      if (event.type === 'error' || event.type === 'turn.failed')
        report.error = message(event.error ?? event.message) ?? 'client error'
    }
    return report
  },
}
