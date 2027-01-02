// What there is on the computer at one moment of a trial (#795). Nobody can know later how much memory there was
// on the second night. It reads the processes by itself, so that it also finds what wl forgot.
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  statfsSync,
} from 'node:fs'
import { freemem, uptime } from 'node:os'
import { sep } from 'node:path'
import { processState } from '../../src/shared/processes.js'
import { listRunning } from '../../src/state/running.js'

/** A process or a container that works in a checkout of wl. */
export interface Found {
  /** Its number, with the moment when it began, because numbers come back. */
  id: string
  /** Its program, and never its arguments, which can have anything. */
  name: string
  /** A wl that goes on is waiting for it. */
  expected: boolean
}

export interface Sample {
  at: string
  /** When the computer started, to tell a restart from a pause. */
  started: string
  processes: Found[]
  /** Null when nobody answers for the containers. */
  containers: Found[] | null
  /** Megabytes. `ours` is what the processes of this sample use together. */
  memory: { ours: number; free: number }
  disk: { free: number; folders: Record<string, number> }
}

interface Row {
  pid: number
  group: number
  kb: number
  start: string
  name: string
}

const MB = 1024 * 1024
const output = (name: string, args: readonly string[]) =>
  execFileSync(name, args, {
    ...{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * MB },
    timeout: 30_000,
    env: { ...process.env, LC_ALL: 'C' },
  })

/** `ps` writes the start as five words, such as Mon Mar  1 20:00:00 2027. */
export function rowsOf(text: string): Row[] {
  return text.split('\n').flatMap((line) => {
    const found = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/.exec(line)
    if (!found) return []
    const [, pid, group, kb, start = '', name = ''] = found
    return [
      {
        ...{ pid: Number(pid), group: Number(group), kb: Number(kb) },
        ...{ start: start.replace(/\s+/g, ' '), name: name.split('/').at(-1)?.trim() ?? name },
      },
    ]
  })
}

/** The folder where each process works. Those of other people are left out, because nobody tells them. */
function foldersOfProcesses(): Map<number, string> {
  const places = new Map<number, string>()
  if (process.platform === 'linux') {
    for (const name of readdirSync('/proc').filter((one) => /^\d+$/.test(one)))
      try {
        places.set(Number(name), readlinkSync(`/proc/${name}/cwd`))
      } catch {
        // It ended, or it is of somebody else.
      }
    return places
  }
  let text = ''
  try {
    text = output('lsof', ['-a', '-d', 'cwd', '-u', String(process.getuid?.() ?? ''), '-Fpn'])
  } catch (error) {
    // It also ends badly when only one process could not be read.
    text = String((error as { stdout?: string }).stdout ?? '')
  }
  let pid = 0
  for (const line of text.split('\n'))
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n')) places.set(pid, line.slice(1))
  return places
}

function processesIn(projects: string, groups: ReadonlySet<number>) {
  const rows = rowsOf(output('ps', ['-A', '-o', 'pid=,pgid=,rss=,lstart=,comm=']))
  const places = foldersOfProcesses()
  const ours = rows.filter(
    ({ pid, group }) =>
      pid !== process.pid &&
      (groups.has(group) || `${places.get(pid) ?? ''}${sep}`.startsWith(projects + sep)),
  )
  const found = ours.map(({ pid, group, start, name }) => ({
    ...{ id: `${pid} ${start}`, name, expected: groups.has(group) },
  }))
  return { found, kb: ours.reduce((sum, { kb }) => sum + kb, 0) }
}

/** The recipes give this name to each container that they make. */
function containers(turns: ReadonlySet<string>): Found[] | null {
  try {
    const format = '{{.ID}}\t{{.Image}}\t{{.Label "wholeloop.turn"}}'
    return output('docker', [
      'ps',
      '--no-trunc',
      '--filter',
      'label=wholeloop.run',
      '--format',
      format,
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('\t'))
      .map(([id = '', name = '', turn = '']) => ({ id, name, expected: turns.has(turn) }))
  } catch {
    return null
  }
}

function sizeOf(folder: string): number {
  try {
    return Math.round(Number(output('du', ['-sk', folder]).split(/\s/)[0]) / 1024)
  } catch (error) {
    // A file that goes away meanwhile makes it end badly, with its sum written.
    return (
      Math.round(Number(String((error as { stdout?: string }).stdout).split(/\s/)[0]) / 1024) || 0
    )
  }
}

/** One sample. It changes nothing in the store. */
export function takeSample(store: string, projects: string, now = new Date()): Sample {
  const working = listRunning(store).filter(({ owner }) => processState(owner) === 'same')
  const { found, kb } = processesIn(
    // The system tells where a process works without any link, such as /var on macOS.
    existsSync(projects) ? realpathSync(projects) : projects,
    new Set(working.map(({ pid }) => pid)),
  )
  const folders = [store, projects].filter((folder) => existsSync(folder))
  const disk = statfsSync(folders[0] ?? process.cwd())
  return {
    at: now.toISOString(),
    // The clock moves a little, and a restart takes longer than this.
    started: new Date(
      Math.round((now.getTime() - uptime() * 1000) / 10_000) * 10_000,
    ).toISOString(),
    processes: found,
    containers: containers(new Set(working.flatMap(({ ends }) => ends?.turn ?? []))),
    memory: { ours: Math.round(kb / 1024), free: Math.round(freemem() / MB) },
    disk: {
      free: Math.round((disk.bavail * disk.bsize) / MB),
      folders: {
        records: folders.includes(store) ? sizeOf(store) : 0,
        checkouts: folders.includes(projects) ? sizeOf(projects) : 0,
      },
    },
  }
}

/** Adds a sample to those that there are, also after one that was cut short. */
export const addSample = (file: string, sample: Sample) =>
  appendFileSync(file, `\n${JSON.stringify(sample)}\n`)

/** One sample now and another each time, until somebody stops it. */
export async function keepSampling(act: () => void, minutes: number): Promise<never> {
  for (;;) {
    act()
    await new Promise((resolve) => setTimeout(resolve, minutes * 60_000))
  }
}
