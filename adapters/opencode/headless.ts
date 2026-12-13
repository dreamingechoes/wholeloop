// Standalone turns remain resumable without sharing the interactive program's server.
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import { message, object, records, string } from '../headless.js'

export const headless: HeadlessClient = {
  start({ prompt, session, model, writes }) {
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
                  ...[
                    'shell',
                    'edit',
                    'external_directory',
                    'webfetch',
                    'websearch',
                    'subagent',
                  ].map((action) => ({ action, resource: '*', effect: 'deny' })),
                  { action: 'shell', resource: 'wl *', effect: 'allow' },
                  ...writes.map((resource) => ({ action: 'edit', resource, effect: 'allow' })),
                ],
              }),
            },
          }
        : {}),
    }
  },
  trace(output) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.sessionID ?? event.sessionId ?? event.session_id)
      const part = object(event.part)
      const state = object(part?.state)
      const command = string(object(state?.input)?.command)
      const refused =
        state?.status === 'error' && /denied|permission|rejected/i.test(String(state.error))
      if (command || refused)
        report.commands.push({ command: command ?? string(part?.tool) ?? 'tool', refused })
      if (event.type === 'error')
        report.error = message(event.error) ?? string(object(event.error)?.name) ?? 'client error'
    }
    return report
  },
}
