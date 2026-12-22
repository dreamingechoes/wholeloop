// Standalone turns remain resumable without sharing the interactive program's server.
import { dirname, join, relative } from 'node:path'
import type { HeadlessClient, HeadlessTrace } from '../../src/install/adapter.js'
import {
  fileCommands,
  message,
  object,
  permissionRefused,
  records,
  refusedCommand,
  string,
} from '../headless.js'

export const headless: HeadlessClient = {
  start({ prompt, session, model, writes, reads = [], readDirs = [], cwd, skills = [] }) {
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
                  ...['read', 'glob', 'grep', 'question'].map((action) => ({
                    action,
                    resource: '*',
                    effect: 'allow',
                  })),
                  ...skills.map((resource) => ({ action: 'skill', resource, effect: 'allow' })),
                  { action: 'shell', resource: 'wl *', effect: 'allow' },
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
  trace(output, context) {
    const report: HeadlessTrace = { commands: [] }
    for (const event of records(output)) {
      report.session ??= string(event.sessionID ?? event.sessionId ?? event.session_id)
      const part = object(event.part)
      if (event.type === 'text') report.message = string(part?.text)?.trim() || report.message
      const state = object(part?.state)
      const command = string(object(state?.input)?.command)
      const refused = state?.status === 'error' && permissionRefused(state.error)
      if (command)
        report.commands.push({
          command: refused ? refusedCommand(command, context) : command,
          refused,
        })
      else if (refused) {
        const tool = string(part?.tool) ?? 'tool'
        const paths = fileCommands(tool, state.input, context)
        for (const label of paths.length ? paths : [tool])
          report.commands.push({ command: label, refused: true })
      }
      if (event.type === 'error')
        report.error = message(event.error) ?? string(object(event.error)?.name) ?? 'client error'
    }
    return report
  },
}
