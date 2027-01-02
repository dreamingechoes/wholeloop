// What wl asks the system to do with a service of the person. Each system has its own program, and
// wl never asks for more than one user: no administrator is needed.
import { account } from '../shared/account.js'
import { CliError, EXIT } from '../shared/errors.js'
import { findOnPath } from '../shared/path-command.js'
import { type CommandResult, runCommand } from '../shared/process.js'
import { shellWord } from '../shared/shell.js'
import { oneLine } from '../status/attention.js'
import type { System } from './definition.js'

const LIMIT_MS = 30_000

interface Loaded {
  loaded: boolean
  pid?: number
  /** How its last process ended, when the system remembers one. */
  exit?: number
}

export interface Services {
  state(name: string): Promise<Loaded>
  load(name: string, file: string): Promise<void>
  /** Leaves the service without a process and out of the next session. */
  unload(name: string): Promise<void>
  start(name: string): Promise<void>
  /** What only the person can do, as a command for them to run. */
  missing(): Promise<{ why: string; command: string }[]>
}

/**
 * What can be done with a service here. Refuses when the program of the system is missing or when
 * it fails.
 */
export function servicesOf(system: System, env: NodeJS.ProcessEnv, cwd: string): Services {
  const ask = (...words: string[]): Promise<CommandResult> =>
    runCommand(words.map(shellWord).join(' '), { cwd, env, timeoutMs: LIMIT_MS })
  const must = async (...words: string[]) => {
    const { exitCode, output } = await ask(...words)
    if (exitCode !== 0)
      throw new CliError(
        `${words.slice(0, 2).join(' ')} failed: ${oneLine(output).line || `exit ${exitCode}`}`,
        EXIT.refused,
        `run it yourself to see why: ${words.map(shellWord).join(' ')}`,
      )
    return output
  }
  const program = system === 'launchd' ? 'launchctl' : 'systemctl'
  if (!findOnPath(program, env))
    throw new CliError(
      `This system has no ${program}, which starts the services of a person.`,
      EXIT.refused,
      'keep wl factory --watch --stay alive with another tool, as docs/guides/factory.md shows.',
    )

  if (system === 'launchd') {
    const domain = `gui/${process.getuid?.()}`
    const state = async (name: string): Promise<Loaded> => {
      const { exitCode, output } = await ask('launchctl', 'print', `${domain}/${name}`)
      const pid = /^\s*pid = (\d+)$/m.exec(output)?.[1]
      const exit = /^\s*last exit code = (\d+)/m.exec(output)?.[1]
      return {
        loaded: exitCode === 0,
        ...(pid ? { pid: Number(pid) } : {}),
        ...(exit ? { exit: Number(exit) } : {}),
      }
    }
    return {
      state,
      async load(name, file) {
        await must('launchctl', 'bootstrap', domain, file)
      },
      async unload(name) {
        if (!(await state(name)).loaded) return
        await must('launchctl', 'bootout', `${domain}/${name}`)
        // It answers before the process has ended, and loading the same name then fails.
        for (let left = 100; left && (await state(name)).loaded; left -= 1)
          await new Promise((resolve) => setTimeout(resolve, 250))
      },
      async start(name) {
        await must('launchctl', 'kickstart', `${domain}/${name}`)
      },
      missing: async () => [],
    }
  }

  const unit = (name: string) => `${name}.service`
  const control = (...words: string[]) => must('systemctl', '--user', ...words)
  return {
    async state(name) {
      const { output } = await ask(
        ...['systemctl', '--user', 'show', unit(name)],
        ...['--property=ActiveState,MainPID,UnitFileState,ExecMainStatus'],
      )
      const value = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(output)?.[1]
      const pid = Number(value('MainPID'))
      const exit = Number(value('ExecMainStatus'))
      return {
        loaded: value('UnitFileState') === 'enabled',
        ...(pid ? { pid } : {}),
        // Without a process yet, it says 0 for both.
        ...(!pid && exit ? { exit } : {}),
      }
    },
    async load(name) {
      await control('daemon-reload')
      await control('enable', unit(name))
      // Also for one that already runs with the file from before.
      await control('restart', unit(name))
    },
    async unload(name) {
      if ((await ask('systemctl', '--user', 'cat', unit(name))).exitCode !== 0) return
      await control('disable', '--now', unit(name))
    },
    async start(name) {
      await control('start', unit(name))
    },
    async missing() {
      const who = account().name ?? String(process.getuid?.() ?? '')
      const { output } = await ask('loginctl', 'show-user', who, '--property=Linger')
      return /^Linger=yes$/m.test(output)
        ? []
        : [
            {
              why: 'It runs only while you have a session. To run without one:',
              command: 'loginctl enable-linger',
            },
          ]
    },
  }
}
