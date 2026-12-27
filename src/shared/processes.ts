// Tell whether a recorded process is still the same one. A process id alone is not enough: the
// system reuses it, and after a restart it may belong to anything.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { program } from './program.js'

export interface ProcessRecord {
  pid: number
  /** When it started, as processStart reads it. */
  process?: string
}

/** `unknown` means that a process has this id and nothing shows whether it is the recorded one. */
type ProcessState = 'same' | 'gone' | 'reused' | 'unknown'

const DATE = /^\w{3} \w{3} +\d{1,2} [\d:]{8} \d{4}$/
const BOOT = '/proc/sys/kernel/random/boot_id'

/**
 * When a process started. Linux derives the date that ps shows from the clock, so a clock
 * correction would change it for a live process. Its ticks within one boot never change.
 */
export function processStart(pid: number): string | undefined {
  try {
    if (process.platform === 'linux') {
      // The command name can hold spaces and brackets, so the fields are counted after it.
      const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)?.split(' ')
      return fields?.[19] ? `${readFileSync(BOOT, 'utf8').trim()} ${fields[19]}` : undefined
    }
    const started = execFileSync(program('ps'), ['-o', 'lstart=', '-p', String(pid)], {
      // The same instant must read the same after the machine changes its time zone.
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return DATE.test(started) ? started : undefined
  } catch {
    return undefined
  }
}

let own: string | undefined

/** This process as a record that another `wl` can compare later, also after a restart. */
export const ownProcess = (): ProcessRecord => {
  own ??= processStart(process.pid)
  return { pid: process.pid, ...(own ? { process: own } : {}) }
}

/**
 * Whether a recorded process is still there. `unknown` means that something has that number and
 * nobody can tell what, so it is not enough to stop it nor to take its place.
 */
export function processState({ pid, process: recorded }: ProcessRecord): ProcessState {
  try {
    process.kill(pid, 0)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return 'gone'
  }
  const current = recorded && processStart(pid)
  // An earlier version recorded a date on every platform. The two forms cannot be compared.
  if (!current || DATE.test(current) !== DATE.test(recorded)) return 'unknown'
  return current === recorded ? 'same' : 'reused'
}

const groupAlive = (pid: number) => {
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    // macOS answers EPERM for a group that only has finished processes left.
    return false
  }
}

/**
 * Stop a process that leads its own group, with everything it started. Only a process that is
 * certainly the recorded one is stopped. False when something may still be running.
 */
export async function stopGroup(leader: ProcessRecord): Promise<'stopped' | 'gone' | false> {
  const state = processState(leader)
  // Its id belongs to something else now, which means that its group had ended before.
  if (state === 'reused') return 'gone'
  if (state === 'gone') return groupAlive(leader.pid) ? false : 'gone'
  if (state === 'unknown') return false
  try {
    process.kill(-leader.pid, 'SIGKILL')
  } catch {
    // It may have ended by itself. The wait below decides.
  }
  const until = Date.now() + 5000
  while (Date.now() < until) {
    if (!groupAlive(leader.pid) && processState(leader) !== 'same') return 'stopped'
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}
