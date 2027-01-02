// Tell whether a recorded process is still the same one. A process id alone is not enough: the
// system reuses it, and after a restart it may belong to anything.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { program } from './program.js'

export interface ProcessRecord {
  pid: number
  /** When it started, as processStart reads it. */
  process?: string
}

/** `unknown` means that a process has this id and nothing shows whether it is the recorded one. */
type ProcessState = 'same' | 'gone' | 'reused' | 'unknown'

const DATE = /^\w{3} \w{3} +\d{1,2} [\d:]{8} \d{4}$/
/** In the place of a date, for one that ended and whose parent did not ask for it yet. */
const ENDED = 'ended'
const BOOT = '/proc/sys/kernel/random/boot_id'

/** What Linux says of a process. The command name can hold spaces and brackets, so the fields come after it. */
function linuxStat(pid: number | string) {
  const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)?.split(' ') ?? []
  return {
    ended: fields[0] === 'Z' || fields[0] === 'X',
    group: Number(fields[2]),
    ticks: fields[19],
  }
}

/**
 * When a process started. Linux derives the date that ps shows from the clock, so a clock
 * correction would change it for a live process. Its ticks within one boot never change.
 */
function startOf(pid: number): string | undefined {
  try {
    if (process.platform === 'linux') {
      const { ticks } = linuxStat(pid)
      return ticks ? `${readFileSync(BOOT, 'utf8').trim()} ${ticks}` : undefined
    }
    const said = execFileSync(program('ps'), ['-o', 'stat=,lstart=', '-p', String(pid)], {
      // The same instant must read the same after the machine changes its time zone.
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const [, state = '', started = ''] = /^(\S+)\s+(.*)$/.exec(said) ?? []
    if (state.startsWith('Z')) return ENDED
    return DATE.test(started) ? started : undefined
  } catch {
    return undefined
  }
}

/** When a process started, to write it down. Nothing for one that is not there or has already ended. */
export function processStart(pid: number): string | undefined {
  const start = startOf(pid)
  return start === ENDED ? undefined : start
}

let own: string | undefined

/** This process as a record that another `wl` can compare later, also after a restart. */
export const ownProcess = (): ProcessRecord => {
  own ??= processStart(process.pid)
  return { pid: process.pid, ...(own ? { process: own } : {}) }
}

/**
 * A number that somebody else owns is there too. One that ended is not, although it keeps its number until its
 * parent asks for it. In a container without an init nobody asks, and it would look at work for ever.
 */
function exists(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
  if (process.platform !== 'linux') return true
  try {
    return !linuxStat(pid).ended
  } catch {
    // It ended between both looks, or this user cannot see it. The signal tells both apart.
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ESRCH'
    }
  }
}

/**
 * Whether a recorded process is still there. `unknown` means that something has that number and
 * nobody can tell what, so it is not enough to stop it nor to take its place.
 */
export function processState({ pid, process: recorded }: ProcessRecord): ProcessState {
  if (!exists(pid)) return 'gone'
  const current = recorded && startOf(pid)
  // It can end between both looks, and then nobody has to doubt whose it is.
  if (current === ENDED || (recorded && !current && !exists(pid))) return 'gone'
  // An earlier version recorded a date on every platform. The two forms cannot be compared.
  if (!current || DATE.test(current) !== DATE.test(recorded)) return 'unknown'
  return current === recorded ? 'same' : 'reused'
}

const groupAlive = (pid: number) => {
  try {
    process.kill(-pid, 0)
  } catch {
    // macOS answers EPERM for a group that only has finished processes left.
    return false
  }
  if (process.platform !== 'linux') return true
  return readdirSync('/proc').some((name) => {
    if (!/^\d+$/.test(name)) return false
    try {
      const { ended, group } = linuxStat(name)
      return group === pid && !ended
    } catch {
      return false
    }
  })
}

/**
 * Ends by force everything in this group, also what one of them was starting at that moment, which a single
 * signal does not reach. The caller knows whose the group is: its number is not given again while it has
 * somebody. False when something of it goes on after some seconds.
 */
export async function endGroup(pid: number): Promise<boolean> {
  const until = Date.now() + 5000
  while (groupAlive(pid)) {
    if (Date.now() >= until) return false
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // It ended meanwhile.
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return true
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
  const until = Date.now() + 5000
  while ((await endGroup(leader.pid)) && Date.now() < until) {
    if (processState(leader) !== 'same') return 'stopped'
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}
