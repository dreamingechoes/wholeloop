// Headless turns keep native session records so scripted replies pass the same check as real ones.
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'

export type SmokeClient = 'claude' | 'opencode'

type Fields = Record<string, unknown>
const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined
const string = (value: unknown) => (typeof value === 'string' ? value : undefined)

const message = (value: unknown) =>
  string(object(object(value)?.data)?.message) ?? string(object(value)?.message) ?? string(value)

export interface Trace {
  session?: string
  commands: { command: string; refused: boolean }[]
  error?: string
}

export function trace(output: string, client: SmokeClient): Trace {
  const report: Trace = { commands: [] }
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) continue
    let event: Fields
    try {
      event = JSON.parse(line) as Fields
    } catch {
      continue
    }
    report.session ??= string(event.sessionID ?? event.sessionId ?? event.session_id)
    if (client === 'claude') {
      const envelope = object(event.message)
      if (event.type === 'assistant' && Array.isArray(envelope?.content)) {
        for (const value of envelope.content) {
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
        }
      }
      if (event.type === 'result' && event.is_error === true)
        report.error =
          (Array.isArray(event.errors)
            ? event.errors.map(message).filter(Boolean).join('\n')
            : undefined) ||
          message(event.result) ||
          'client result error'
    } else {
      const part = object(event.part)
      const state = object(part?.state)
      const command = string(object(state?.input)?.command)
      if ((part?.tool === 'bash' || part?.name === 'bash') && command) {
        report.commands.push({
          command,
          refused:
            state?.status === 'error' && /denied|permission|rejected/i.test(String(state.error)),
        })
      }
      if (event.type === 'error')
        report.error = message(event.error) ?? string(object(event.error)?.name) ?? 'client error'
    }
  }
  return report
}

export function headlessArgs(
  client: SmokeClient,
  prompt: string,
  session?: string,
  model?: string,
) {
  if (client === 'opencode') {
    return [
      'run',
      '--standalone',
      '--format',
      'json',
      ...(model ? ['--model', model] : []),
      ...(session ? ['--session', session] : []),
      prompt,
    ]
  }
  return [
    '-p',
    prompt,
    '--verbose',
    '--output-format',
    'stream-json',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    'project,local',
    '--permission-prompts',
    'none',
    '--permission-mode',
    'acceptEdits',
    ...(model ? ['--model', model] : []),
    ...(session ? ['--resume', session] : []),
  ]
}

export function runTurn(
  client: SmokeClient,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ output: string; error?: string }> {
  const directory = realpathSync(cwd)
  return new Promise((resolve) => {
    const child = spawn(client, args, {
      cwd: directory,
      // The client may select a workspace from the inherited shell directory.
      env: { ...env, PWD: directory, INIT_CWD: directory },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let error: string | undefined
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      output += data
    })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (data: string) => {
      stderr = (stderr + data).slice(-4096)
    })
    child.on('error', (failure: NodeJS.ErrnoException) => {
      error = failure.code ?? 'could not start the client'
    })
    const stop = () => {
      error = 'client interrupted'
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // The process may already have exited.
      }
    }
    const timer = setTimeout(
      () => {
        stop()
        error = 'client timed out'
      },
      15 * 60 * 1000,
    )
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    child.on('close', (code) => {
      process.removeListener('SIGINT', stop)
      process.removeListener('SIGTERM', stop)
      clearTimeout(timer)
      resolve({
        output,
        error: error ?? (code === 0 ? undefined : stderr.trim() || `client exited ${code}`),
      })
    })
  })
}
